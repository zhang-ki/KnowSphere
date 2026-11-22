package com.knowsphere.resource;

public enum RegisterableResourceType {
    WEB_PAGE,
    GIT_REPOSITORY;

    public ResourceType toResourceType() {
        return switch (this) {
            case WEB_PAGE -> ResourceType.WEB_PAGE;
            case GIT_REPOSITORY -> ResourceType.GIT_REPOSITORY;
        };
    }
}
