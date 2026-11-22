package com.knowsphere.identity;

import com.knowsphere.shared.ApiException;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.security.authentication.DisabledException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;

@Service
public class IdentityProvisioningService {

    private final UserRepository userRepository;
    private final TransactionTemplate requiresNewTx;
    private final TransactionTemplate readOnlyTx;

    public IdentityProvisioningService(
            UserRepository userRepository,
            PlatformTransactionManager transactionManager
    ) {
        this.userRepository = userRepository;
        this.requiresNewTx = new TransactionTemplate(transactionManager);
        this.requiresNewTx.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        this.readOnlyTx = new TransactionTemplate(transactionManager);
        this.readOnlyTx.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        this.readOnlyTx.setReadOnly(true);
    }

    public ActorPrincipal resolveOrProvisionActiveUser(
            String externalSubject,
            String displayName,
            String email
    ) {
        Optional<UserEntity> existing = readOnlyTx.execute(
                status -> userRepository.findByExternalSubject(externalSubject)
        );
        UserEntity user = existing.orElseGet(() -> createOrFetchUser(externalSubject, displayName, email));

        if (user.getStatus() != UserStatus.ACTIVE) {
            throw new DisabledException("User account is disabled");
        }
        return ActorPrincipal.from(user);
    }

    public UserEntity getActiveUserOrThrow(UUID userId) {
        UserEntity user = userRepository.findById(userId)
                .orElseThrow(() -> ApiException.notFound("目标用户不存在"));
        if (user.getStatus() != UserStatus.ACTIVE) {
            throw ApiException.invalidState("目标用户当前处于禁用状态");
        }
        return user;
    }

    public UserEntity getUserOrThrow(UUID userId) {
        return userRepository.findById(userId)
                .orElseThrow(() -> ApiException.notFound("用户不存在"));
    }

    private UserEntity createOrFetchUser(String externalSubject, String displayName, String email) {
        String resolvedName = (displayName == null || displayName.isBlank())
                ? truncate(externalSubject, 120)
                : truncate(displayName.trim(), 120);
        String resolvedEmail = (email == null || email.isBlank())
                ? null
                : truncate(email.trim(), 255);

        try {
            return requiresNewTx.execute(status -> {
                Instant now = Instant.now();
                UserEntity created = new UserEntity(
                        UUID.randomUUID(),
                        externalSubject,
                        resolvedName,
                        resolvedEmail,
                        UserStatus.ACTIVE,
                        now,
                        now
                );
                return userRepository.saveAndFlush(created);
            });
        } catch (DataIntegrityViolationException ex) {
            return readOnlyTx.execute(status ->
                    userRepository.findByExternalSubject(externalSubject).orElseThrow(() -> ex)
            );
        }
    }

    private String truncate(String value, int maxLen) {
        return value.length() <= maxLen ? value : value.substring(0, maxLen);
    }
}
