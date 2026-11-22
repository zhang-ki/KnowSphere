package com.knowsphere.space;

public enum SpaceRole {
    OWNER,
    ADMIN,
    EDITOR,
    CONTRIBUTOR,
    VIEWER;

    public boolean canManageMembers() {
        return this == OWNER || this == ADMIN;
    }

    public boolean canAssignRole(SpaceRole targetRole) {
        if (this == OWNER) {
            return true;
        }
        return this == ADMIN && targetRole != OWNER;
    }

    public boolean canManageKnowledgeBases() {
        return this == OWNER || this == ADMIN || this == EDITOR;
    }

    public boolean canWriteResourcesAndTasks() {
        return this == OWNER || this == ADMIN || this == EDITOR || this == CONTRIBUTOR;
    }
}
