package com.knowsphere.storage;

import org.springframework.boot.autoconfigure.condition.ConditionalOnMissingBean;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
@EnableConfigurationProperties(StorageProperties.class)
public class StorageConfiguration {

    @Bean
    @ConditionalOnProperty(prefix = "knowsphere.storage", name = "provider", havingValue = "local", matchIfMissing = true)
    public ObjectStoragePort localObjectStoragePort(StorageProperties properties) {
        return new LocalObjectStorageAdapter(properties);
    }

    @Bean
    @ConditionalOnMissingBean(ObjectStoragePort.class)
    public ObjectStoragePort unavailableObjectStoragePort() {
        return new UnavailableObjectStorageAdapter();
    }
}
