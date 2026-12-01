package com.knowsphere.identity;

import com.knowsphere.auth.AuthProperties;
import jakarta.servlet.DispatcherType;
import java.util.List;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Profile;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;

@Configuration
@EnableWebSecurity
public class SecurityConfig {

    @Bean
    public SecurityFilterChain securityFilterChain(
            HttpSecurity http,
            ApiAuthenticationEntryPoint authenticationEntryPoint,
            ApiAccessDeniedHandler accessDeniedHandler,
            AuthProperties authProperties,
            List<ExternalAuthenticator> authenticators,
            ObjectProvider<DevActorAuthenticationFilter> devActorFilterProvider
    ) throws Exception {
        PortAuthenticationFilter portFilter = new PortAuthenticationFilter(authenticators, authenticationEntryPoint);
        CookieCsrfOriginFilter csrfOriginFilter = new CookieCsrfOriginFilter(
                authProperties.getCookieName(),
                authProperties.isCookieSecure(),
                accessDeniedHandler
        );

        http
                .csrf(AbstractHttpConfigurer::disable)
                .httpBasic(AbstractHttpConfigurer::disable)
                .formLogin(AbstractHttpConfigurer::disable)
                .logout(AbstractHttpConfigurer::disable)
                .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .exceptionHandling(ex -> ex
                        .authenticationEntryPoint(authenticationEntryPoint)
                        .accessDeniedHandler(accessDeniedHandler)
                )
                .authorizeHttpRequests(auth -> auth
                        .dispatcherTypeMatchers(DispatcherType.ASYNC).permitAll()
                        .requestMatchers("/actuator/health", "/actuator/health/**", "/actuator/info").permitAll()
                        .requestMatchers(
                                "/api/v1/auth/send-code",
                                "/api/v1/auth/register",
                                "/api/v1/auth/login",
                                "/api/v1/auth/login-code",
                                "/api/v1/auth/logout",
                                "/api/v1/internal/**"
                        ).permitAll()
                        .anyRequest().authenticated()
                )
                .addFilterBefore(csrfOriginFilter, UsernamePasswordAuthenticationFilter.class)
                .addFilterBefore(portFilter, UsernamePasswordAuthenticationFilter.class);

        DevActorAuthenticationFilter devFilter = devActorFilterProvider.getIfAvailable();
        if (devFilter != null) {
            http.addFilterBefore(devFilter, PortAuthenticationFilter.class);
        }

        return http.build();
    }

    @Bean
    @Profile({"local", "test"})
    public FilterRegistrationBean<DevActorAuthenticationFilter> disableDevFilterServletRegistration(
            DevActorAuthenticationFilter filter
    ) {
        FilterRegistrationBean<DevActorAuthenticationFilter> registration = new FilterRegistrationBean<>(filter);
        registration.setEnabled(false);
        return registration;
    }
}
