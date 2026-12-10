package com.knowsphere.auth;

import com.knowsphere.identity.ActorPrincipal;
import com.knowsphere.identity.UserEntity;
import com.knowsphere.identity.UserRepository;
import com.knowsphere.identity.UserStatus;
import com.knowsphere.organization.OrganizationEntity;
import com.knowsphere.organization.OrganizationMemberEntity;
import com.knowsphere.organization.OrganizationMemberRepository;
import com.knowsphere.organization.OrganizationMemberRole;
import com.knowsphere.organization.OrganizationMemberStatus;
import com.knowsphere.organization.OrganizationRepository;
import com.knowsphere.organization.OrganizationService;
import com.knowsphere.organization.OrganizationStatus;
import com.knowsphere.shared.ApiException;
import com.knowsphere.shared.AuditService;
import com.knowsphere.shared.ErrorCode;
import com.knowsphere.space.CurrentActorResponse;
import com.knowsphere.space.MembershipStatus;
import com.knowsphere.space.SpaceAuthorizationService;
import com.knowsphere.space.SpaceEntity;
import com.knowsphere.space.SpaceMemberEntity;
import com.knowsphere.space.SpaceMemberRepository;
import com.knowsphere.space.SpaceRepository;
import com.knowsphere.space.SpaceRole;
import com.knowsphere.space.SpaceService;
import com.knowsphere.space.SpaceStatus;
import com.knowsphere.space.SpaceType;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.regex.Pattern;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

@Service
public class AuthService {

    private static final Pattern EMAIL_PATTERN = Pattern.compile("^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}$");
    private static final Pattern CODE_PATTERN = Pattern.compile("^[0-9]{6}$");

    private final AuthProperties authProperties;
    private final EmailSenderPort emailSender;
    private final PasswordEncoder passwordEncoder;
    private final UserRepository userRepository;
    private final UserCredentialRepository userCredentialRepository;
    private final EmailVerificationCodeRepository codeRepository;
    private final AuthSessionRepository sessionRepository;
    private final OrganizationRepository organizationRepository;
    private final OrganizationMemberRepository organizationMemberRepository;
    private final OrganizationInvitationRepository invitationRepository;
    private final OrganizationService organizationService;
    private final SpaceRepository spaceRepository;
    private final SpaceMemberRepository spaceMemberRepository;
    private final SpaceService spaceService;
    private final SpaceAuthorizationService spaceAuthorizationService;
    private final AuditService auditService;
    private final TransactionTemplate requiresNewTx;

    public AuthService(
            AuthProperties authProperties,
            EmailSenderPort emailSender,
            PasswordEncoder passwordEncoder,
            UserRepository userRepository,
            UserCredentialRepository userCredentialRepository,
            EmailVerificationCodeRepository codeRepository,
            AuthSessionRepository sessionRepository,
            OrganizationRepository organizationRepository,
            OrganizationMemberRepository organizationMemberRepository,
            OrganizationInvitationRepository invitationRepository,
            OrganizationService organizationService,
            SpaceRepository spaceRepository,
            SpaceMemberRepository spaceMemberRepository,
            SpaceService spaceService,
            SpaceAuthorizationService spaceAuthorizationService,
            AuditService auditService,
            PlatformTransactionManager transactionManager
    ) {
        this.authProperties = authProperties;
        this.emailSender = emailSender;
        this.passwordEncoder = passwordEncoder;
        this.userRepository = userRepository;
        this.userCredentialRepository = userCredentialRepository;
        this.codeRepository = codeRepository;
        this.sessionRepository = sessionRepository;
        this.organizationRepository = organizationRepository;
        this.organizationMemberRepository = organizationMemberRepository;
        this.invitationRepository = invitationRepository;
        this.organizationService = organizationService;
        this.spaceRepository = spaceRepository;
        this.spaceMemberRepository = spaceMemberRepository;
        this.spaceService = spaceService;
        this.spaceAuthorizationService = spaceAuthorizationService;
        this.auditService = auditService;
        this.requiresNewTx = new TransactionTemplate(transactionManager);
        this.requiresNewTx.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
    }

    public AuthDtos.SendCodeResponse sendVerificationCode(AuthDtos.SendCodeRequest request) {
        if (request == null) {
            throw ApiException.invalidArgument("请求体不能为空");
        }
        String email = normalizeEmail(request.email());
        String purpose = normalizePurpose(request.purpose());
        Instant now = Instant.now();

        if ("REGISTER".equals(purpose) && userCredentialRepository.existsByEmailNormalized(email)) {
            throw ApiException.conflict("该邮箱已注册，请直接登录");
        }
        if ("LOGIN".equals(purpose) && !userCredentialRepository.existsByEmailNormalized(email)) {
            throw ApiException.notFound("该邮箱尚未注册，请先注册账号");
        }

        Optional<EmailVerificationCodeEntity> latest =
                codeRepository.findFirstByEmailNormalizedAndPurposeOrderByCreatedAtDesc(email, purpose);
        if (latest.isPresent()) {
            long elapsed = Duration.between(latest.get().getCreatedAt(), now).getSeconds();
            int cooldown = Math.max(1, authProperties.getCodeCooldownSeconds());
            if (elapsed < cooldown) {
                long remaining = cooldown - elapsed;
                throw new ApiException(
                        ErrorCode.RATE_LIMITED,
                        "发送过于频繁，请在 " + remaining + " 秒后重试"
                );
            }
        }

        String rawCode = AuthCrypto.generateNumericCode();
        String salt = AuthCrypto.generateSaltHex();
        String hash = AuthCrypto.hashVerificationCode(email, purpose, salt, rawCode);
        int ttlSeconds = Math.max(60, authProperties.getCodeTtlSeconds());
        Instant expiresAt = now.plusSeconds(ttlSeconds);

        String subject = "REGISTER".equals(purpose)
                ? "【KnowSphere】邮箱注册验证码"
                : "【KnowSphere】邮箱登录验证码";
        String body = "您好，\n\n您的 KnowSphere 验证码为：" + rawCode
                + "\n有效期 " + (ttlSeconds / 60) + " 分钟，请勿泄露给他人。\n"
                + "如非本人操作，请忽略此邮件。";

        emailSender.sendPlainText(email, subject, body);

        requiresNewTx.executeWithoutResult(status -> {
            EmailVerificationCodeEntity entity = new EmailVerificationCodeEntity(
                    UUID.randomUUID(),
                    email,
                    purpose,
                    hash,
                    salt,
                    5,
                    expiresAt,
                    now
            );
            codeRepository.saveAndFlush(entity);
        });

        return new AuthDtos.SendCodeResponse(
                email,
                purpose,
                ttlSeconds,
                authProperties.getCodeCooldownSeconds(),
                "验证码已发送至 " + email + "，请查收邮件"
        );
    }

    public AuthDtos.AuthResult register(AuthDtos.RegisterRequest request, String userAgent) {
        if (request == null) {
            throw ApiException.invalidArgument("请求体不能为空");
        }
        String email = normalizeEmail(request.email());
        String code = normalizeCode(request.code());
        String password = validatePassword(request.password());
        String displayName = (request.displayName() == null || request.displayName().isBlank())
                ? defaultDisplayName(email)
                : truncate(request.displayName().trim(), 120);
        String orgName = (request.organizationName() == null || request.organizationName().isBlank())
                ? null
                : truncate(request.organizationName().trim(), 120);

        verifyAndConsumeCode(email, "REGISTER", code);

        record RegistrationCommit(UserEntity user, String rawToken, Instant expiresAt, int acceptedInvites) {
        }

        RegistrationCommit committed = requiresNewTx.execute(status -> {
            if (userCredentialRepository.existsByEmailNormalized(email)) {
                throw ApiException.conflict("该邮箱已注册，请直接登录");
            }
            Instant now = Instant.now();
            UUID userId = UUID.randomUUID();
            UserEntity user = new UserEntity(
                    userId,
                    "email:" + email,
                    displayName,
                    email,
                    UserStatus.ACTIVE,
                    now,
                    now
            );
            userRepository.saveAndFlush(user);

            String passwordHash = passwordEncoder.encode(password);
            UserCredentialEntity credential = new UserCredentialEntity(userId, email, passwordHash, true, now);
            credential.recordLoginSuccess(now);
            userCredentialRepository.saveAndFlush(credential);

            if (orgName != null) {
                createInitialOrganizationAndTeamSpace(userId, orgName, now);
            }

            int accepted = acceptPendingInvitationsInTx(userId, email, now);

            String rawToken = AuthCrypto.generateSessionToken();
            Instant expiresAt = now.plus(Duration.ofHours(Math.max(1, authProperties.getSessionTtlHours())));
            AuthSessionEntity session = new AuthSessionEntity(
                    UUID.randomUUID(),
                    userId,
                    AuthCrypto.sha256Hex(rawToken),
                    expiresAt,
                    truncateNullable(userAgent, 255),
                    now
            );
            sessionRepository.saveAndFlush(session);

            auditService.record(
                    userId,
                    "AUTH_REGISTERED",
                    "USER",
                    userId,
                    null,
                    Map.of(
                            "email", email,
                            "createdOrganization", orgName != null,
                            "acceptedInvitations", accepted
                    )
            );
            return new RegistrationCommit(user, rawToken, expiresAt, accepted);
        });

        CurrentActorResponse actorContext = spaceService.getCurrentActorContext(ActorPrincipal.from(committed.user()));
        return new AuthDtos.AuthResult(
                committed.rawToken(),
                committed.expiresAt(),
                actorContext,
                committed.acceptedInvites()
        );
    }

    public AuthDtos.AuthResult loginWithPassword(AuthDtos.LoginPasswordRequest request, String userAgent) {
        if (request == null) {
            throw ApiException.invalidArgument("请求体不能为空");
        }
        String email = normalizeEmail(request.email());
        if (request.password() == null || request.password().isEmpty()) {
            throw ApiException.invalidArgument("请输入密码");
        }

        UserCredentialEntity cred = userCredentialRepository.findByEmailNormalized(email)
                .orElseThrow(() -> ApiException.unauthenticated("邮箱或密码错误"));

        Instant now = Instant.now();
        if (cred.getLockedUntil() != null && cred.getLockedUntil().isAfter(now)) {
            throw new ApiException(ErrorCode.RATE_LIMITED, "密码错误次数过多，账号已暂时锁定，请稍后再试或使用邮箱验证码登录");
        }

        if (!passwordEncoder.matches(request.password(), cred.getPasswordHash())) {
            requiresNewTx.executeWithoutResult(status -> {
                UserCredentialEntity managed = userCredentialRepository.findByUserIdForUpdate(cred.getUserId()).orElseThrow();
                Instant lockUntil = now.plus(Duration.ofMinutes(Math.max(1, authProperties.getLockoutMinutes())));
                managed.recordLoginFailure(Math.max(1, authProperties.getMaxLoginFailures()), lockUntil, now);
                userCredentialRepository.saveAndFlush(managed);
            });
            throw ApiException.unauthenticated("邮箱或密码错误");
        }

        return issueSessionForEmail(email, userAgent, "AUTH_LOGIN_PASSWORD");
    }

    public AuthDtos.AuthResult loginWithCode(AuthDtos.LoginCodeRequest request, String userAgent) {
        if (request == null) {
            throw ApiException.invalidArgument("请求体不能为空");
        }
        String email = normalizeEmail(request.email());
        String code = normalizeCode(request.code());

        if (!userCredentialRepository.existsByEmailNormalized(email)) {
            throw ApiException.notFound("该邮箱尚未注册，请先注册账号");
        }
        verifyAndConsumeCode(email, "LOGIN", code);
        return issueSessionForEmail(email, userAgent, "AUTH_LOGIN_CODE");
    }

    @Transactional
    public void logout(String rawToken) {
        if (rawToken == null || rawToken.isBlank()) {
            return;
        }
        String hash = AuthCrypto.sha256Hex(rawToken.trim());
        sessionRepository.findByTokenHash(hash).ifPresent(session -> {
            if (session.getRevokedAt() == null) {
                session.revoke(Instant.now());
                sessionRepository.saveAndFlush(session);
            }
        });
    }

    @Transactional
    public AuthDtos.OrgInvitationResponse inviteToOrganization(
            ActorPrincipal actor,
            UUID organizationId,
            AuthDtos.CreateOrgInvitationRequest request
    ) {
        if (request == null) {
            throw ApiException.invalidArgument("邀请请求不能为空");
        }
        OrganizationEntity org = organizationService.requireTeamSpaceCreationPermission(organizationId, actor.userId());
        String email = normalizeEmail(request.email());
        OrganizationMemberRole orgRole = parseInviteOrgRole(request.orgRole());
        SpaceRole spaceRole = null;
        SpaceEntity targetSpace = null;
        if (request.spaceId() != null) {
            targetSpace = spaceRepository.findById(request.spaceId())
                    .filter(s -> s.getType() == SpaceType.TEAM && organizationId.equals(s.getOrganizationId()))
                    .orElseThrow(() -> ApiException.notFound("目标团队空间不存在或不属于该组织"));
            spaceAuthorizationService.requireManageMembers(targetSpace.getId(), actor.userId());
            if (targetSpace.getStatus() != SpaceStatus.ACTIVE) {
                throw ApiException.invalidState("目标团队空间已归档，无法邀请新成员");
            }
            spaceRole = parseInviteSpaceRole(request.spaceRole());
        }

        Instant now = Instant.now();
        Optional<UserCredentialEntity> existingCred = userCredentialRepository.findByEmailNormalized(email);
        String initialStatus = existingCred.isPresent() ? "ACCEPTED" : "PENDING";

        OrganizationInvitationEntity invitation = new OrganizationInvitationEntity(
                UUID.randomUUID(),
                organizationId,
                targetSpace != null ? targetSpace.getId() : null,
                email,
                orgRole.name(),
                spaceRole != null ? spaceRole.name() : null,
                actor.userId(),
                initialStatus,
                now
        );

        if (existingCred.isPresent()) {
            invitation.markAccepted(now);
            grantMembershipInTx(
                    existingCred.get().getUserId(),
                    organizationId,
                    orgRole,
                    targetSpace != null ? targetSpace.getId() : null,
                    spaceRole,
                    actor.userId(),
                    now
            );
        }

        invitationRepository.saveAndFlush(invitation);
        auditService.record(
                actor.userId(),
                "ORGANIZATION_INVITATION_CREATED",
                "ORGANIZATION",
                organizationId,
                targetSpace != null ? targetSpace.getId() : null,
                Map.of("inviteeEmail", email, "orgRole", orgRole.name(), "status", invitation.getStatus())
        );

        if (emailSender.isConfigured()) {
            try {
                String spaceHint = targetSpace != null ? "（并加入团队空间：" + targetSpace.getName() + "）" : "";
                emailSender.sendPlainText(
                        email,
                        "【KnowSphere】组织邀请通知：" + org.getName(),
                        "您好，\n\n" + actor.displayName() + " 邀请您加入 KnowSphere 组织「" + org.getName() + "」"
                                + spaceHint + "。\n请使用此邮箱注册或登录 KnowSphere 即可自动加入。"
                );
            } catch (RuntimeException ignored) {
                // Invitation is already persisted; email notification is best-effort.
            }
        }

        return AuthDtos.OrgInvitationResponse.from(invitation);
    }

    @Transactional(readOnly = true)
    public List<AuthDtos.OrgInvitationResponse> listOrganizationInvitations(ActorPrincipal actor, UUID organizationId) {
        organizationService.requireTeamSpaceCreationPermission(organizationId, actor.userId());
        return invitationRepository.findByOrganizationIdOrderByCreatedAtDesc(organizationId).stream()
                .map(AuthDtos.OrgInvitationResponse::from)
                .toList();
    }

    private AuthDtos.AuthResult issueSessionForEmail(String email, String userAgent, String auditAction) {
        record LoginCommit(UserEntity user, String rawToken, Instant expiresAt, int acceptedInvites) {
        }

        LoginCommit committed = requiresNewTx.execute(status -> {
            UserCredentialEntity cred = userCredentialRepository.findByEmailNormalized(email)
                    .orElseThrow(() -> ApiException.unauthenticated("账号不存在"));
            UserEntity user = userRepository.findById(cred.getUserId())
                    .orElseThrow(() -> ApiException.unauthenticated("账号不存在"));
            if (user.getStatus() != UserStatus.ACTIVE) {
                throw ApiException.forbidden("账号当前已禁用");
            }
            Instant now = Instant.now();
            cred.recordLoginSuccess(now);
            userCredentialRepository.saveAndFlush(cred);

            int accepted = acceptPendingInvitationsInTx(user.getId(), email, now);

            String rawToken = AuthCrypto.generateSessionToken();
            Instant expiresAt = now.plus(Duration.ofHours(Math.max(1, authProperties.getSessionTtlHours())));
            AuthSessionEntity session = new AuthSessionEntity(
                    UUID.randomUUID(),
                    user.getId(),
                    AuthCrypto.sha256Hex(rawToken),
                    expiresAt,
                    truncateNullable(userAgent, 255),
                    now
            );
            sessionRepository.saveAndFlush(session);

            auditService.record(
                    user.getId(),
                    auditAction,
                    "USER",
                    user.getId(),
                    null,
                    Map.of("email", email, "acceptedInvitations", accepted)
            );
            return new LoginCommit(user, rawToken, expiresAt, accepted);
        });

        CurrentActorResponse actorContext = spaceService.getCurrentActorContext(ActorPrincipal.from(committed.user()));
        return new AuthDtos.AuthResult(
                committed.rawToken(),
                committed.expiresAt(),
                actorContext,
                committed.acceptedInvites()
        );
    }

    private void verifyAndConsumeCode(String email, String purpose, String code) {
        ApiException failure = requiresNewTx.execute(status -> {
            EmailVerificationCodeEntity latest = codeRepository
                    .findTopByEmailNormalizedAndPurposeOrderByCreatedAtDesc(email, purpose)
                    .orElse(null);
            if (latest == null) {
                return ApiException.invalidArgument("请先获取邮箱验证码");
            }

            Instant now = Instant.now();
            if (latest.getConsumedAt() != null) {
                return ApiException.invalidArgument("该验证码已使用，请重新获取");
            }
            if (!latest.getExpiresAt().isAfter(now)) {
                return ApiException.invalidArgument("验证码已过期，请重新获取");
            }
            if (latest.getAttemptCount() >= latest.getMaxAttempts()) {
                return new ApiException(ErrorCode.RATE_LIMITED, "验证码错误次数过多，请重新获取");
            }

            String expectedHash = AuthCrypto.hashVerificationCode(email, purpose, latest.getCodeSalt(), code);
            if (!AuthCrypto.constantTimeEquals(expectedHash, latest.getCodeHash())) {
                latest.incrementAttempt();
                codeRepository.saveAndFlush(latest);
                if (latest.getAttemptCount() >= latest.getMaxAttempts()) {
                    return new ApiException(ErrorCode.RATE_LIMITED, "验证码错误次数过多，请重新获取");
                }
                return ApiException.invalidArgument("邮箱验证码不正确");
            }

            latest.markConsumed(now);
            codeRepository.saveAndFlush(latest);
            return null;
        });
        if (failure != null) {
            throw failure;
        }
    }

    private void createInitialOrganizationAndTeamSpace(UUID ownerUserId, String orgName, Instant now) {
        UUID orgId = UUID.randomUUID();
        String slug = buildUniqueSlug(orgName);
        OrganizationEntity org = new OrganizationEntity(
                orgId,
                orgName,
                slug,
                OrganizationStatus.ACTIVE,
                ownerUserId,
                now,
                now
        );
        organizationRepository.saveAndFlush(org);
        organizationMemberRepository.saveAndFlush(new OrganizationMemberEntity(
                UUID.randomUUID(),
                orgId,
                ownerUserId,
                OrganizationMemberRole.OWNER,
                OrganizationMemberStatus.ACTIVE,
                now,
                now
        ));

        UUID teamSpaceId = UUID.randomUUID();
        SpaceEntity teamSpace = new SpaceEntity(
                teamSpaceId,
                truncate(orgName + " 团队空间", 120),
                SpaceType.TEAM,
                ownerUserId,
                orgId,
                null,
                SpaceStatus.ACTIVE,
                now,
                now
        );
        spaceRepository.saveAndFlush(teamSpace);
        spaceMemberRepository.saveAndFlush(new SpaceMemberEntity(
                UUID.randomUUID(),
                teamSpaceId,
                ownerUserId,
                SpaceRole.OWNER,
                MembershipStatus.ACTIVE,
                ownerUserId,
                now,
                now
        ));
    }

    private int acceptPendingInvitationsInTx(UUID userId, String emailNormalized, Instant now) {
        List<OrganizationInvitationEntity> pending =
                invitationRepository.findByEmailNormalizedAndStatus(emailNormalized, "PENDING");
        int count = 0;
        for (OrganizationInvitationEntity invite : pending) {
            grantMembershipInTx(
                    userId,
                    invite.getOrganizationId(),
                    OrganizationMemberRole.valueOf(invite.getOrgRole()),
                    invite.getSpaceId(),
                    invite.getSpaceRole() != null ? SpaceRole.valueOf(invite.getSpaceRole()) : null,
                    invite.getInvitedBy(),
                    now
            );
            invite.markAccepted(now);
            invitationRepository.saveAndFlush(invite);
            count++;
        }
        return count;
    }

    private void grantMembershipInTx(
            UUID userId,
            UUID organizationId,
            OrganizationMemberRole orgRole,
            UUID spaceId,
            SpaceRole spaceRole,
            UUID invitedBy,
            Instant now
    ) {
        Optional<OrganizationMemberEntity> existingOrgMember = organizationMemberRepository
                .findByOrganizationIdAndUserId(organizationId, userId);
        if (existingOrgMember.isEmpty()) {
            organizationMemberRepository.saveAndFlush(new OrganizationMemberEntity(
                    UUID.randomUUID(),
                    organizationId,
                    userId,
                    orgRole,
                    OrganizationMemberStatus.ACTIVE,
                    now,
                    now
            ));
        } else if (existingOrgMember.get().getStatus() != OrganizationMemberStatus.ACTIVE) {
            existingOrgMember.get().reactivate(orgRole, now);
            organizationMemberRepository.saveAndFlush(existingOrgMember.get());
        }
        if (spaceId != null && spaceRole != null) {
            Optional<SpaceMemberEntity> existingSpaceMember =
                    spaceMemberRepository.findBySpaceIdAndUserId(spaceId, userId);
            if (existingSpaceMember.isEmpty()) {
                spaceMemberRepository.saveAndFlush(new SpaceMemberEntity(
                        UUID.randomUUID(),
                        spaceId,
                        userId,
                        spaceRole,
                        MembershipStatus.ACTIVE,
                        invitedBy,
                        now,
                        now
                ));
            } else if (existingSpaceMember.get().getStatus() != MembershipStatus.ACTIVE) {
                existingSpaceMember.get().reactivate(spaceRole, invitedBy, now);
                spaceMemberRepository.saveAndFlush(existingSpaceMember.get());
            }
        }
    }

    private String normalizeEmail(String raw) {
        if (raw == null || raw.isBlank()) {
            throw ApiException.invalidArgument("邮箱不能为空");
        }
        String normalized = raw.trim().toLowerCase(Locale.ROOT);
        if (normalized.length() > 255 || !EMAIL_PATTERN.matcher(normalized).matches()) {
            throw ApiException.invalidArgument("请输入合法的邮箱地址");
        }
        return normalized;
    }

    private String normalizePurpose(String raw) {
        if (raw == null || raw.isBlank()) {
            throw ApiException.invalidArgument("验证码用途不能为空（REGISTER 或 LOGIN）");
        }
        String normalized = raw.trim().toUpperCase(Locale.ROOT);
        if (!"REGISTER".equals(normalized) && !"LOGIN".equals(normalized)) {
            throw ApiException.invalidArgument("验证码用途仅支持 REGISTER 或 LOGIN");
        }
        return normalized;
    }

    private String normalizeCode(String raw) {
        if (raw == null || !CODE_PATTERN.matcher(raw.trim()).matches()) {
            throw ApiException.invalidArgument("请输入 6 位数字验证码");
        }
        return raw.trim();
    }

    private String validatePassword(String raw) {
        if (raw == null || raw.length() < 8 || raw.length() > 128) {
            throw ApiException.invalidArgument("密码长度需在 8 到 128 位之间");
        }
        return raw;
    }

    private OrganizationMemberRole parseInviteOrgRole(String raw) {
        if (raw == null || raw.isBlank()) {
            return OrganizationMemberRole.MEMBER;
        }
        String normalized = raw.trim().toUpperCase(Locale.ROOT);
        if ("ADMIN".equals(normalized)) {
            return OrganizationMemberRole.ADMIN;
        }
        if ("MEMBER".equals(normalized)) {
            return OrganizationMemberRole.MEMBER;
        }
        throw ApiException.invalidArgument("组织邀请角色仅支持 ADMIN 或 MEMBER");
    }

    private SpaceRole parseInviteSpaceRole(String raw) {
        if (raw == null || raw.isBlank()) {
            return SpaceRole.CONTRIBUTOR;
        }
        try {
            SpaceRole role = SpaceRole.valueOf(raw.trim().toUpperCase(Locale.ROOT));
            if (role == SpaceRole.OWNER) {
                throw ApiException.invalidArgument("团队空间邀请角色不能为 OWNER");
            }
            return role;
        } catch (IllegalArgumentException ex) {
            throw ApiException.invalidArgument("非法的团队空间角色");
        }
    }

    private String defaultDisplayName(String email) {
        int at = email.indexOf('@');
        return at > 0 ? truncate(email.substring(0, at), 120) : email;
    }

    private String buildUniqueSlug(String name) {
        String ascii = name.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]+", "-").replaceAll("^-|-$", "");
        String prefix = ascii.isEmpty() ? "org" : truncate(ascii, 40);
        return prefix + "-" + UUID.randomUUID().toString().substring(0, 8);
    }

    private String truncate(String value, int maxLen) {
        return value.length() <= maxLen ? value : value.substring(0, maxLen);
    }

    private String truncateNullable(String value, int maxLen) {
        if (value == null || value.isBlank()) {
            return null;
        }
        String trimmed = value.trim();
        return trimmed.length() <= maxLen ? trimmed : trimmed.substring(0, maxLen);
    }
}
