package com.knowsphere.auth;

public interface EmailSenderPort {

    boolean isConfigured();

    void sendPlainText(String recipientEmail, String subject, String body);
}
