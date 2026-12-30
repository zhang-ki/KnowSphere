package com.knowsphere.messaging;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.knowsphere.resource.InternalResourceSyncController;
import com.knowsphere.resource.ResourceObjectContent;
import com.knowsphere.resource.ResourceService;
import com.knowsphere.shared.ApiException;
import com.knowsphere.shared.ErrorCode;
import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.http.HttpStatus;

class KnowSphereMessagingPropertiesTest {

    @TempDir
    Path tempDir;

    @Test
    void resolveInternalSyncTokenReadsFileAndStripsUtf8BomWhenEnvIsBlank() throws Exception {
        Path tokenFile = tempDir.resolve("internal_sync_token");
        Files.writeString(tokenFile, "\uFEFFabc123token456\r\n", StandardCharsets.UTF_8);

        KnowSphereMessagingProperties props = new KnowSphereMessagingProperties();
        props.setInternalSyncToken("");
        props.setInternalSyncTokenFile(tokenFile.toString());

        assertEquals("abc123token456", props.resolveInternalSyncToken());
    }

    @Test
    void resolveInternalSyncTokenPrefersExplicitValueOverFile() throws Exception {
        Path tokenFile = tempDir.resolve("internal_sync_token");
        Files.writeString(tokenFile, "file-token", StandardCharsets.UTF_8);

        KnowSphereMessagingProperties props = new KnowSphereMessagingProperties();
        props.setInternalSyncToken("env-token");
        props.setInternalSyncTokenFile(tokenFile.toString());

        assertEquals("env-token", props.resolveInternalSyncToken());
    }

    @Test
    void resolveInternalSyncTokenFailsClosedWhenFileMissingOrBlank() throws Exception {
        KnowSphereMessagingProperties missingProps = new KnowSphereMessagingProperties();
        missingProps.setInternalSyncTokenFile(tempDir.resolve("does-not-exist").toString());
        assertEquals("", missingProps.resolveInternalSyncToken());

        Path blankFile = tempDir.resolve("blank_token");
        Files.writeString(blankFile, "\uFEFF   \n", StandardCharsets.UTF_8);
        KnowSphereMessagingProperties blankProps = new KnowSphereMessagingProperties();
        blankProps.setInternalSyncTokenFile(blankFile.toString());
        assertEquals("", blankProps.resolveInternalSyncToken());
    }

    @Test
    void internalResourceSyncControllerAcceptsFileTokenAndRejectsInvalidToken() throws Exception {
        Path tokenFile = tempDir.resolve("internal_sync_token");
        Files.writeString(tokenFile, "\uFEFFpersisted-secret-token", StandardCharsets.UTF_8);

        KnowSphereMessagingProperties props = new KnowSphereMessagingProperties();
        props.setInternalSyncToken("");
        props.setInternalSyncTokenFile(tokenFile.toString());

        UUID spaceId = UUID.randomUUID();
        UUID resourceId = UUID.randomUUID();
        UUID versionId = UUID.randomUUID();
        ResourceService resourceService = mock(ResourceService.class);
        when(resourceService.loadInternalResourceVersionContent(spaceId, resourceId, versionId))
                .thenReturn(new ResourceObjectContent(
                        versionId,
                        resourceId,
                        1,
                        "sample.md",
                        "text/markdown",
                        5L,
                        "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824",
                        new ByteArrayInputStream("hello".getBytes(StandardCharsets.UTF_8))
                ));

        InternalResourceSyncController controller = new InternalResourceSyncController(resourceService, props);

        var ok = controller.fetchResourceVersionContent(spaceId, resourceId, versionId, "persisted-secret-token");
        assertEquals(HttpStatus.OK, ok.getStatusCode());

        ApiException forbidden = assertThrows(
                ApiException.class,
                () -> controller.fetchResourceVersionContent(spaceId, resourceId, versionId, "wrong-token")
        );
        assertEquals(ErrorCode.FORBIDDEN, forbidden.errorCode());

        ApiException missing = assertThrows(
                ApiException.class,
                () -> controller.fetchResourceVersionContent(spaceId, resourceId, versionId, null)
        );
        assertEquals(ErrorCode.FORBIDDEN, missing.errorCode());
    }
}
