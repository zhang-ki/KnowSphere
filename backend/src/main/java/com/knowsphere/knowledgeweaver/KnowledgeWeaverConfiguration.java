package com.knowsphere.knowledgeweaver;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Profile;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.scheduling.concurrent.ThreadPoolTaskScheduler;
import org.springframework.web.client.RestClient;

@Configuration
@EnableConfigurationProperties(KnowledgeWeaverProperties.class)
public class KnowledgeWeaverConfiguration {

    @Bean
    public KnowledgeWeaverClient knowledgeWeaverClient(
            KnowledgeWeaverProperties properties,
            RestClient.Builder restClientBuilder,
            ObjectMapper objectMapper
    ) {
        SimpleClientHttpRequestFactory factory = new SimpleClientHttpRequestFactory();
        factory.setConnectTimeout(Math.max(500, properties.getConnectTimeoutMs()));
        factory.setReadTimeout(Math.max(1_000, properties.getReadTimeoutMs()));
        RestClient restClient = restClientBuilder.clone()
                .requestFactory(factory)
                .build();
        return new HttpKnowledgeWeaverClient(properties, restClient, objectMapper);
    }

    @Configuration
    @Profile("!test")
    @EnableScheduling
    static class RefreshSchedulingConfiguration {
        @Bean(defaultCandidate = false)
        ThreadPoolTaskScheduler kwRefreshScheduler() {
            ThreadPoolTaskScheduler scheduler = new ThreadPoolTaskScheduler();
            scheduler.setThreadNamePrefix("kw-resource-refresh-");
            return scheduler;
        }

        @Bean
        RefreshTicker kwRefreshTicker(KnowledgeWeaverRefreshReconciler reconciler) {
            return new RefreshTicker(reconciler);
        }
    }

    static class RefreshTicker {
        private final KnowledgeWeaverRefreshReconciler reconciler;

        RefreshTicker(KnowledgeWeaverRefreshReconciler reconciler) {
            this.reconciler = reconciler;
        }

        @Scheduled(fixedDelay = 2000, scheduler = "kwRefreshScheduler")
        void tick() {
            reconciler.reconcile();
        }
    }
}
