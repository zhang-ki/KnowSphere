CREATE TABLE users (
    id UUID NOT NULL PRIMARY KEY,
    external_subject VARCHAR(255) NOT NULL,
    display_name VARCHAR(120) NOT NULL,
    email VARCHAR(255),
    status VARCHAR(32) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL,
    CONSTRAINT uq_users_external_subject UNIQUE (external_subject),
    CONSTRAINT chk_users_status CHECK (status IN ('ACTIVE', 'DISABLED'))
);

CREATE TABLE organizations (
    id UUID NOT NULL PRIMARY KEY,
    name VARCHAR(120) NOT NULL,
    slug VARCHAR(64) NOT NULL,
    status VARCHAR(32) NOT NULL,
    created_by UUID NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL,
    CONSTRAINT uq_organizations_slug UNIQUE (slug),
    CONSTRAINT fk_organizations_created_by FOREIGN KEY (created_by) REFERENCES users (id),
    CONSTRAINT chk_organizations_status CHECK (status IN ('ACTIVE', 'ARCHIVED'))
);

CREATE TABLE organization_members (
    id UUID NOT NULL PRIMARY KEY,
    organization_id UUID NOT NULL,
    user_id UUID NOT NULL,
    role VARCHAR(32) NOT NULL,
    status VARCHAR(32) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL,
    CONSTRAINT uq_org_members_org_user UNIQUE (organization_id, user_id),
    CONSTRAINT fk_org_members_org FOREIGN KEY (organization_id) REFERENCES organizations (id),
    CONSTRAINT fk_org_members_user FOREIGN KEY (user_id) REFERENCES users (id),
    CONSTRAINT chk_org_members_role CHECK (role IN ('OWNER', 'ADMIN', 'MEMBER')),
    CONSTRAINT chk_org_members_status CHECK (status IN ('ACTIVE', 'REMOVED'))
);

CREATE TABLE spaces (
    id UUID NOT NULL PRIMARY KEY,
    name VARCHAR(120) NOT NULL,
    type VARCHAR(32) NOT NULL,
    owner_user_id UUID NOT NULL,
    organization_id UUID,
    personal_owner_user_id UUID,
    status VARCHAR(32) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL,
    CONSTRAINT uq_spaces_personal_owner UNIQUE (personal_owner_user_id),
    CONSTRAINT fk_spaces_owner FOREIGN KEY (owner_user_id) REFERENCES users (id),
    CONSTRAINT fk_spaces_org FOREIGN KEY (organization_id) REFERENCES organizations (id),
    CONSTRAINT fk_spaces_personal_owner FOREIGN KEY (personal_owner_user_id) REFERENCES users (id),
    CONSTRAINT chk_spaces_type CHECK (type IN ('PERSONAL', 'TEAM')),
    CONSTRAINT chk_spaces_status CHECK (status IN ('ACTIVE', 'ARCHIVED')),
    CONSTRAINT chk_spaces_type_consistency CHECK (
        (type = 'PERSONAL' AND organization_id IS NULL AND personal_owner_user_id = owner_user_id)
        OR
        (type = 'TEAM' AND organization_id IS NOT NULL AND personal_owner_user_id IS NULL)
    )
);

CREATE TABLE space_members (
    id UUID NOT NULL PRIMARY KEY,
    space_id UUID NOT NULL,
    user_id UUID NOT NULL,
    role VARCHAR(32) NOT NULL,
    status VARCHAR(32) NOT NULL,
    invited_by UUID,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL,
    CONSTRAINT uq_space_members_space_user UNIQUE (space_id, user_id),
    CONSTRAINT fk_space_members_space FOREIGN KEY (space_id) REFERENCES spaces (id),
    CONSTRAINT fk_space_members_user FOREIGN KEY (user_id) REFERENCES users (id),
    CONSTRAINT fk_space_members_invited_by FOREIGN KEY (invited_by) REFERENCES users (id),
    CONSTRAINT chk_space_members_role CHECK (role IN ('OWNER', 'ADMIN', 'EDITOR', 'CONTRIBUTOR', 'VIEWER')),
    CONSTRAINT chk_space_members_status CHECK (status IN ('ACTIVE', 'INVITED', 'REMOVED'))
);

CREATE TABLE idempotency_records (
    id UUID NOT NULL PRIMARY KEY,
    actor_user_id UUID NOT NULL,
    http_method VARCHAR(16) NOT NULL,
    request_path VARCHAR(255) NOT NULL,
    idempotency_key VARCHAR(128) NOT NULL,
    request_hash VARCHAR(64) NOT NULL,
    response_status INTEGER NOT NULL,
    response_body VARCHAR(32768) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    CONSTRAINT uq_idempotency_scope_key UNIQUE (actor_user_id, http_method, request_path, idempotency_key),
    CONSTRAINT fk_idempotency_actor FOREIGN KEY (actor_user_id) REFERENCES users (id)
);

CREATE TABLE audit_events (
    id UUID NOT NULL PRIMARY KEY,
    actor_user_id UUID,
    action VARCHAR(64) NOT NULL,
    object_type VARCHAR(64) NOT NULL,
    object_id UUID,
    space_id UUID,
    request_id VARCHAR(64) NOT NULL,
    trace_id VARCHAR(64) NOT NULL,
    occurred_at TIMESTAMP WITH TIME ZONE NOT NULL,
    metadata_json VARCHAR(16384) NOT NULL,
    CONSTRAINT fk_audit_actor FOREIGN KEY (actor_user_id) REFERENCES users (id)
);

CREATE INDEX idx_org_members_user_status ON organization_members (user_id, status);
CREATE INDEX idx_spaces_org_id ON spaces (organization_id);
CREATE INDEX idx_spaces_owner_id ON spaces (owner_user_id);
CREATE INDEX idx_space_members_user_status ON space_members (user_id, status);
CREATE INDEX idx_space_members_space_status ON space_members (space_id, status);
CREATE INDEX idx_audit_events_space_occurred ON audit_events (space_id, occurred_at);
CREATE INDEX idx_audit_events_request_id ON audit_events (request_id);
