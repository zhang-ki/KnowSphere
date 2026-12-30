package com.knowsphere.resource;

import com.knowsphere.messaging.KnowSphereMessagingProperties;
import com.knowsphere.shared.ApiException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.UUID;
import org.springframework.core.io.InputStreamResource;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Scoped internal content-fetch endpoint for authorized agent sync bridges (kw-external-v1).
 * Fail-closed: returns 403 unless {@code knowsphere.messaging.internal-sync-token} is configured
 * and matches the {@code X-KS-Internal-Token} header in constant time.
 */
@RestController
@RequestMapping("/api/v1/internal")
public class InternalResourceSyncController {

    public static final String TOKEN_HEADER = "X-KS-Internal-Token";

    private final ResourceService resourceService;
    private final KnowSphereMessagingProperties messagingProperties;

    public InternalResourceSyncController(
            ResourceService resourceService,
            KnowSphereMessagingProperties messagingProperties
    ) {
        this.resourceService = resourceService;
        this.messagingProperties = messagingProperties;
    }

    @GetMapping("/spaces/{spaceId}/resources/{resourceId}/versions/{versionId}/content")
    public ResponseEntity<InputStreamResource> fetchResourceVersionContent(
            @PathVariable("spaceId") UUID spaceId,
            @PathVariable("resourceId") UUID resourceId,
            @PathVariable("versionId") UUID versionId,
            @RequestHeader(name = TOKEN_HEADER, required = false) String providedToken
    ) {
        requireValidInternalToken(providedToken);
        ResourceObjectContent content = resourceService.loadInternalResourceVersionContent(
                spaceId,
                resourceId,
                versionId
        );
        MediaType mediaType;
        try {
            mediaType = content.mediaType() != null
                    ? MediaType.parseMediaType(content.mediaType())
                    : MediaType.APPLICATION_OCTET_STREAM;
        } catch (IllegalArgumentException ex) {
            mediaType = MediaType.APPLICATION_OCTET_STREAM;
        }
        return ResponseEntity.ok()
                .contentType(mediaType)
                .contentLength(content.sizeBytes())
                .header("X-KS-Checksum-SHA256", content.checksumSha256())
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"" + sanitizeHeaderFilename(content.fileName()) + "\"")
                .body(new InputStreamResource(content.content()));
    }

    private void requireValidInternalToken(String providedToken) {
        String configured = messagingProperties.resolveInternalSyncToken();
        if (configured == null || configured.isBlank() || providedToken == null || providedToken.isBlank()) {
            throw ApiException.forbidden("内部资源同步端点未授权访问");
        }
        byte[] expectedBytes = configured.trim().getBytes(StandardCharsets.UTF_8);
        byte[] actualBytes = providedToken.trim().getBytes(StandardCharsets.UTF_8);
        if (!MessageDigest.isEqual(expectedBytes, actualBytes)) {
            throw ApiException.forbidden("内部资源同步端点凭证无效");
        }
    }

    private String sanitizeHeaderFilename(String rawName) {
        if (rawName == null || rawName.isBlank()) {
            return "resource.bin";
        }
        return rawName.replaceAll("[\\r\\n\"\\\\/]", "_");
    }
}
