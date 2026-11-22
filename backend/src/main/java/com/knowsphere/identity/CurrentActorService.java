package com.knowsphere.identity;

import com.knowsphere.shared.ApiException;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;

@Service
public class CurrentActorService {

    public ActorPrincipal requireCurrentActor() {
        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
        if (authentication == null || !authentication.isAuthenticated()) {
            throw ApiException.unauthenticated("认证身份缺失或会话已过期，请重新登录");
        }
        Object principal = authentication.getPrincipal();
        if (!(principal instanceof ActorPrincipal actor)) {
            throw ApiException.unauthenticated("认证身份无效，请重新登录");
        }
        if (actor.status() != UserStatus.ACTIVE) {
            throw ApiException.unauthenticated("当前用户账户已禁用");
        }
        return actor;
    }
}
