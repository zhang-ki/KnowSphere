package com.knowsphere;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;

@SpringBootTest(
        webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {
                "knowsphere.storage.max-upload-bytes=128",
                "spring.servlet.multipart.max-file-size=256B",
                "spring.servlet.multipart.max-request-size=2KB"
        }
)
@ActiveProfiles("test")
class B03PayloadLimitIntegrationTest {

    @TempDir
    static Path tempStorageRoot;

    @DynamicPropertySource
    static void overrideStorageRoot(DynamicPropertyRegistry registry) {
        registry.add("knowsphere.storage.local-root", () -> tempStorageRoot.toAbsolutePath().toString());
    }

    @Autowired
    private TestRestTemplate restTemplate;

    @Autowired
    private ObjectMapper objectMapper;

    @Test
    void serviceLimitAndServletMultipartLimitBothReturn413PayloadTooLarge() throws Exception {
        String ownerSub = "oidc|b03-413-" + UUID.randomUUID();

        HttpHeaders authHeaders = new HttpHeaders();
        authHeaders.set("X-Dev-User-Subject", ownerSub);
        ResponseEntity<String> meRes = restTemplate.exchange(
                "/api/v1/me",
                HttpMethod.GET,
                new HttpEntity<>(authHeaders),
                String.class
        );
        assertThat(meRes.getStatusCode()).isEqualTo(HttpStatus.OK);
        String spaceId = objectMapper.readTree(meRes.getBody()).path("personalSpaceId").asText();

        HttpHeaders jsonHeaders = new HttpHeaders();
        jsonHeaders.set("X-Dev-User-Subject", ownerSub);
        jsonHeaders.setContentType(MediaType.APPLICATION_JSON);
        ResponseEntity<String> kbRes = restTemplate.postForEntity(
                "/api/v1/spaces/" + spaceId + "/knowledge-bases",
                new HttpEntity<>("{\"name\":\"Size Limit KB\"}", jsonHeaders),
                String.class
        );
        assertThat(kbRes.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        String kbId = objectMapper.readTree(kbRes.getBody()).path("id").asText();

        // 1. Exceeds knowsphere.storage.max-upload-bytes=128 (within servlet limit 256B) -> 413
        byte[] serviceLimitPayload = ("%PDF-1.4\n" + "a".repeat(160)).getBytes(StandardCharsets.UTF_8);
        ResponseEntity<String> res1 = uploadBytes(ownerSub, kbId, "service-limit.pdf", "application/pdf", serviceLimitPayload);
        assertThat(res1.getStatusCode()).isEqualTo(HttpStatus.PAYLOAD_TOO_LARGE);
        JsonNode err1 = objectMapper.readTree(res1.getBody());
        assertThat(err1.path("error").path("code").asText()).isEqualTo("PAYLOAD_TOO_LARGE");
        assertThat(err1.path("error").path("details").get(0).path("reason").asText()).isEqualTo("SIZE_LIMIT_EXCEEDED");

        // 2. Exceeds Tomcat spring.servlet.multipart.max-file-size=256B -> MaxUploadSizeExceededException -> 413
        byte[] servletLimitPayload = ("%PDF-1.4\n" + "b".repeat(512)).getBytes(StandardCharsets.UTF_8);
        ResponseEntity<String> res2 = uploadBytes(ownerSub, kbId, "servlet-limit.pdf", "application/pdf", servletLimitPayload);
        assertThat(res2.getStatusCode()).isEqualTo(HttpStatus.PAYLOAD_TOO_LARGE);
        JsonNode err2 = objectMapper.readTree(res2.getBody());
        assertThat(err2.path("error").path("code").asText()).isEqualTo("PAYLOAD_TOO_LARGE");
        assertThat(err2.path("error").path("details").get(0).path("reason").asText()).isEqualTo("SIZE_LIMIT_EXCEEDED");
    }

    private ResponseEntity<String> uploadBytes(
            String subject,
            String kbId,
            String fileName,
            String contentType,
            byte[] content
    ) {
        HttpHeaders partHeaders = new HttpHeaders();
        partHeaders.setContentType(MediaType.parseMediaType(contentType));
        HttpEntity<ByteArrayResource> fileEntity = new HttpEntity<>(new ByteArrayResource(content) {
            @Override
            public String getFilename() {
                return fileName;
            }
        }, partHeaders);

        MultiValueMap<String, Object> body = new LinkedMultiValueMap<>();
        body.add("file", fileEntity);

        HttpHeaders reqHeaders = new HttpHeaders();
        reqHeaders.set("X-Dev-User-Subject", subject);
        reqHeaders.setContentType(MediaType.MULTIPART_FORM_DATA);

        return restTemplate.postForEntity(
                "/api/v1/knowledge-bases/" + kbId + "/resources/upload",
                new HttpEntity<>(body, reqHeaders),
                String.class
        );
    }
}
