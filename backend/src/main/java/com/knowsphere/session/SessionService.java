package com.knowsphere.session;

import com.knowsphere.identity.ActorPrincipal;
import com.knowsphere.shared.ApiException;
import com.knowsphere.shared.AuditService;
import com.knowsphere.shared.ErrorDetail;
import com.knowsphere.shared.IdempotencyService;
import com.knowsphere.shared.PageResponse;
import com.knowsphere.shared.PaginationParams;
import com.knowsphere.space.SpaceAuthorizationService;
import com.knowsphere.space.SpaceStatus;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class SessionService {

    private final SessionRepository sessionRepository;
    private final SessionQueryRepository sessionQueryRepository;
    private final SessionTaskCountPort taskCountPort;
    private final SpaceAuthorizationService spaceAuthorizationService;
    private final IdempotencyService idempotencyService;
    private final AuditService auditService;

    public SessionService(
            SessionRepository sessionRepository,
            SessionQueryRepository sessionQueryRepository,
            SessionTaskCountPort taskCountPort,
            SpaceAuthorizationService spaceAuthorizationService,
            IdempotencyService idempotencyService,
            AuditService auditService
    ) {
        this.sessionRepository = sessionRepository;
        this.sessionQueryRepository = sessionQueryRepository;
        this.taskCountPort = taskCountPort;
        this.spaceAuthorizationService = spaceAuthorizationService;
        this.idempotencyService = idempotencyService;
        this.auditService = auditService;
    }

    @Transactional(readOnly = true)
    public PageResponse<SessionResponse> listSessions(
            ActorPrincipal actor,
            UUID spaceId,
            SessionStatus status,
            Integer rawPage,
            Integer rawPageSize
    ) {
        if (spaceId != null) {
            spaceAuthorizationService.requireMember(spaceId, actor.userId());
        }
        Pageable pageable = PaginationParams.toPageable(rawPage, rawPageSize, Sort.unsorted());
        return sessionQueryRepository.findAccessibleSessions(actor.userId(), spaceId, status, pageable);
    }

    public ResponseEntity<SessionResponse> createSession(
            ActorPrincipal actor,
            CreateSessionRequest rawRequest,
            String idempotencyKey
    ) {
        if (rawRequest.spaceId() == null) {
            throw ApiException.invalidArgument(
                    "spaceId 不能为空",
                    List.of(new ErrorDetail("spaceId", "REQUIRED", "SPACE_ID_REQUIRED", "请提供目标空间 ID"))
            );
        }
        return createSessionInSpace(
                actor,
                rawRequest.spaceId(),
                rawRequest.title(),
                "/api/v1/sessions",
                idempotencyKey
        );
    }

    public ResponseEntity<SessionResponse> createSessionForSpace(
            ActorPrincipal actor,
            UUID spaceId,
            CreateSessionRequest rawRequest,
            String idempotencyKey
    ) {
        if (rawRequest.spaceId() != null && !rawRequest.spaceId().equals(spaceId)) {
            throw ApiException.invalidArgument(
                    "路径中的 spaceId 与请求体中的 spaceId 不一致",
                    List.of(new ErrorDetail("spaceId", "MISMATCH", "SPACE_ID_MISMATCH", "请求体 spaceId 与路径不一致"))
            );
        }
        return createSessionInSpace(
                actor,
                spaceId,
                rawRequest.title(),
                "/api/v1/spaces/" + spaceId + "/sessions",
                idempotencyKey
        );
    }

    private ResponseEntity<SessionResponse> createSessionInSpace(
            ActorPrincipal actor,
            UUID spaceId,
            String rawTitle,
            String requestPath,
            String idempotencyKey
    ) {
        SpaceAuthorizationService.SpaceAccessContext spaceContext =
                spaceAuthorizationService.requireWriteAccess(spaceId, actor.userId());
        requireActiveSpace(spaceContext);

        String trimmedTitle = normalizeTitle(rawTitle);
        CreateSessionRequest normalized = new CreateSessionRequest(spaceId, trimmedTitle);

        return idempotencyService.execute(
                actor.userId(),
                "POST",
                requestPath,
                idempotencyKey,
                normalized,
                HttpStatus.CREATED,
                SessionResponse.class,
                () -> createSessionInternal(actor, spaceId, trimmedTitle)
        );
    }

    @Transactional(readOnly = true)
    public SessionResponse getSession(ActorPrincipal actor, UUID sessionId) {
        SessionEntity session = requireReadableSession(sessionId, actor.userId());
        long count = taskCountPort.countTasksBySessionId(session.getId());
        return SessionResponse.from(session, count);
    }

    @Transactional
    public SessionResponse updateSession(
            ActorPrincipal actor,
            UUID sessionId,
            UpdateSessionRequest request
    ) {
        if (request == null || (request.title() == null && request.status() == null)) {
            throw ApiException.invalidArgument(
                    "必须至少提供一个更新字段（title 或 status）",
                    List.of(new ErrorDetail(null, "EMPTY_PATCH", "AT_LEAST_ONE_FIELD_REQUIRED", "请提供需要更新的字段"))
            );
        }
        SessionEntity lookup = sessionRepository.findById(sessionId)
                .orElseThrow(() -> ApiException.notFound("请求的会话不存在或当前不可见"));
        SpaceAuthorizationService.SpaceAccessContext spaceContext =
                spaceAuthorizationService.requireWriteAccess(lookup.getSpaceId(), actor.userId());
        requireActiveSpace(spaceContext);

        String normalizedTitle = request.title() == null ? null : normalizeTitle(request.title());

        SessionEntity locked = sessionRepository.findByIdForUpdate(sessionId)
                .orElseThrow(() -> ApiException.notFound("请求的会话不存在或当前不可见"));
        SessionStatus previousStatus = locked.getStatus();
        Instant now = Instant.now();
        locked.updateMetadata(normalizedTitle, request.status(), now);
        sessionRepository.saveAndFlush(locked);

        String auditAction = resolveSessionUpdateAuditAction(previousStatus, locked.getStatus());
        auditService.record(
                actor.userId(),
                auditAction,
                "SESSION",
                locked.getId(),
                locked.getSpaceId(),
                Map.of(
                        "title", locked.getTitle(),
                        "previousStatus", previousStatus.name(),
                        "newStatus", locked.getStatus().name()
                )
        );

        long count = taskCountPort.countTasksBySessionId(locked.getId());
        return SessionResponse.from(locked, count);
    }

    private String resolveSessionUpdateAuditAction(SessionStatus previousStatus, SessionStatus newStatus) {
        if (previousStatus != SessionStatus.ARCHIVED && newStatus == SessionStatus.ARCHIVED) {
            return "SESSION_ARCHIVED";
        }
        if (previousStatus == SessionStatus.ARCHIVED && newStatus == SessionStatus.ACTIVE) {
            return "SESSION_RESTORED";
        }
        return "SESSION_UPDATED";
    }

    @Transactional(readOnly = true)
    public SessionEntity requireReadableSession(UUID sessionId, UUID userId) {
        SessionEntity session = sessionRepository.findById(sessionId)
                .orElseThrow(() -> ApiException.notFound("请求的会话不存在或当前不可见"));
        spaceAuthorizationService.requireMember(session.getSpaceId(), userId);
        return session;
    }

    @Transactional(readOnly = true)
    public SessionEntity requireActiveSessionInSpace(UUID sessionId, UUID spaceId) {
        SessionEntity session = sessionRepository.findByIdAndSpaceId(sessionId, spaceId)
                .orElseThrow(() -> ApiException.notFound("请求的会话不存在或当前不可见"));
        if (session.getStatus() != SessionStatus.ACTIVE) {
            throw ApiException.invalidState(
                    "目标会话处于已归档状态，不允许追加任务",
                    List.of(new ErrorDetail("sessionId", "SESSION_ARCHIVED", "ARCHIVED_SESSION_IMMUTABLE", "会话已归档"))
            );
        }
        return session;
    }

    private SessionResponse createSessionInternal(
            ActorPrincipal actor,
            UUID spaceId,
            String title
    ) {
        SpaceAuthorizationService.SpaceAccessContext spaceContext =
                spaceAuthorizationService.requireWriteAccess(spaceId, actor.userId());
        requireActiveSpace(spaceContext);

        Instant now = Instant.now();
        UUID sessionId = UUID.randomUUID();
        SessionEntity entity = new SessionEntity(
                sessionId,
                spaceId,
                actor.userId(),
                title,
                SessionStatus.ACTIVE,
                now,
                now
        );
        sessionRepository.saveAndFlush(entity);

        auditService.record(
                actor.userId(),
                "SESSION_CREATED",
                "SESSION",
                sessionId,
                spaceId,
                Map.of("title", entity.getTitle())
        );

        return SessionResponse.from(entity, 0L);
    }

    private void requireActiveSpace(SpaceAuthorizationService.SpaceAccessContext spaceContext) {
        if (spaceContext.space().getStatus() != SpaceStatus.ACTIVE) {
            throw ApiException.invalidState(
                    "空间处于已归档状态，不允许创建会话或发起任务",
                    List.of(new ErrorDetail("spaceId", "SPACE_ARCHIVED", "ARCHIVED_SPACE", "空间已归档"))
            );
        }
    }

    private String normalizeTitle(String rawTitle) {
        if (rawTitle == null) {
            throw ApiException.invalidArgument(
                    "会话标题不能为空",
                    List.of(new ErrorDetail("title", "REQUIRED", "INVALID_SESSION_TITLE", "请提供会话标题"))
            );
        }
        String trimmed = rawTitle.trim();
        if (trimmed.isEmpty() || trimmed.length() > 200) {
            throw ApiException.invalidArgument(
                    "会话标题长度必须在 1 到 200 个字符之间",
                    List.of(new ErrorDetail("title", "INVALID_LENGTH", "INVALID_SESSION_TITLE", "会话标题不合法"))
            );
        }
        return trimmed;
    }
}
