CREATE TABLE user_credentials (
    user_id UUID NOT NULL PRIMARY KEY,
    email_normalized VARCHAR(255) NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    email_verified BOOLEAN NOT NULL DEFAULT TRUE,
    failed_login_attempts INTEGER NOT NULL DEFAULT 0,
    locked_until TIMESTAMP WITH TIME ZONE,
    last_login_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL,
    CONSTRAINT uq_user_credentials_email UNIQUE (email_normalized),
    CONSTRAINT fk_user_credentials_user FOREIGN KEY (user_id) REFERENCES users (id)
);

CREATE TABLE email_verification_codes (
    id UUID NOT NULL PRIMARY KEY,
    email_normalized VARCHAR(255) NOT NULL,
    purpose VARCHAR(32) NOT NULL,
    code_hash VARCHAR(64) NOT NULL,
    code_salt VARCHAR(64) NOT NULL,
    attempt_count INTEGER NOT NULL DEFAULT 0,
    max_attempts INTEGER NOT NULL DEFAULT 5,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    consumed_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL,
    CONSTRAINT chk_email_codes_purpose CHECK (purpose IN ('REGISTER', 'LOGIN', 'ORG_INVITE'))
);

CREATE TABLE auth_sessions (
    id UUID NOT NULL PRIMARY KEY,
    user_id UUID NOT NULL,
    token_hash VARCHAR(64) NOT NULL,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    revoked_at TIMESTAMP WITH TIME ZONE,
    user_agent VARCHAR(255),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL,
    last_seen_at TIMESTAMP WITH TIME ZONE NOT NULL,
    CONSTRAINT uq_auth_sessions_token_hash UNIQUE (token_hash),
    CONSTRAINT fk_auth_sessions_user FOREIGN KEY (user_id) REFERENCES users (id)
);

CREATE TABLE organization_invitations (
    id UUID NOT NULL PRIMARY KEY,
    organization_id UUID NOT NULL,
    space_id UUID,
    email_normalized VARCHAR(255) NOT NULL,
    org_role VARCHAR(32) NOT NULL,
    space_role VARCHAR(32),
    invited_by UUID NOT NULL,
    status VARCHAR(32) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL,
    accepted_at TIMESTAMP WITH TIME ZONE,
    CONSTRAINT fk_org_invites_org FOREIGN KEY (organization_id) REFERENCES organizations (id),
    CONSTRAINT fk_org_invites_space FOREIGN KEY (space_id) REFERENCES spaces (id),
    CONSTRAINT fk_org_invites_inviter FOREIGN KEY (invited_by) REFERENCES users (id),
    CONSTRAINT chk_org_invites_org_role CHECK (org_role IN ('ADMIN', 'MEMBER')),
    CONSTRAINT chk_org_invites_space_role CHECK (space_role IS NULL OR space_role IN ('ADMIN', 'EDITOR', 'CONTRIBUTOR', 'VIEWER')),
    CONSTRAINT chk_org_invites_status CHECK (status IN ('PENDING', 'ACCEPTED', 'REVOKED'))
);

CREATE INDEX idx_email_codes_lookup ON email_verification_codes (email_normalized, purpose, created_at);
CREATE INDEX idx_auth_sessions_user ON auth_sessions (user_id, revoked_at);
CREATE INDEX idx_org_invites_email_status ON organization_invitations (email_normalized, status);
