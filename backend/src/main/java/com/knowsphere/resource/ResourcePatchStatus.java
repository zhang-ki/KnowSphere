package com.knowsphere.resource;

public enum ResourcePatchStatus {
    REGISTERED,
    STORED,
    ARCHIVED;

    public ResourceStatus toResourceStatus() {
        return switch (this) {
            case REGISTERED -> ResourceStatus.REGISTERED;
            case STORED -> ResourceStatus.STORED;
            case ARCHIVED -> ResourceStatus.ARCHIVED;
        };
    }
}
