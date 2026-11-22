package com.knowsphere;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class B01ApiContractAndFlowIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Test
    void fullB01LifecycleMatchesOpenApiAndSharedFixtures() throws Exception {
        JsonNode b01Fixture = loadFixture("b01-b02-identity-spaces.json");
        JsonNode errorFixture = loadFixture("error-responses.json");
        JsonNode paginationFixture = loadFixture("pagination-and-empty-states.json");

        String aliceSubject = "oidc|alice-flow-" + UUID.randomUUID();
        String aliceName = "张敏 (Alice)";
        String aliceEmail = "alice-flow@example.org";

        String carolSubject = "oidc|carol-flow-" + UUID.randomUUID();
        String carolName = "陈雪 (Carol)";
        String carolEmail = "carol-flow@example.org";

        // 0. Unauthenticated request in test profile still rejected with 401 UNAUTHENTICATED
        MvcResult unauthRes = mockMvc.perform(get("/api/v1/me"))
                .andExpect(status().isUnauthorized())
                .andReturn();
        assertMatchesErrorEnvelopeSchema(
                objectMapper.readTree(unauthRes.getResponse().getContentAsString()),
                errorFixture.path("cases").path("unauthenticated401").path("response")
        );

        // 1. Provision Carol via /me so she exists as target member
        MvcResult carolMeRes = mockMvc.perform(get("/api/v1/me")
                        .header("X-Dev-User-Subject", carolSubject)
                        .header("X-Dev-User-Name", carolName)
                        .header("X-Dev-User-Email", carolEmail))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode carolMeJson = objectMapper.readTree(carolMeRes.getResponse().getContentAsString());
        UUID carolUserId = UUID.fromString(carolMeJson.path("user").path("id").asText());

        // 2. Alice calls /api/v1/me -> initializes personal space idempotently
        MvcResult aliceMe1 = mockMvc.perform(get("/api/v1/me")
                        .header("X-Request-Id", "req_alice_me_01")
                        .header("X-Trace-Id", "trc_alice_me_01")
                        .header("X-Dev-User-Subject", aliceSubject)
                        .header("X-Dev-User-Name", aliceName)
                        .header("X-Dev-User-Email", aliceEmail))
                .andExpect(status().isOk())
                .andExpect(header().string("X-Request-Id", "req_alice_me_01"))
                .andReturn();
        JsonNode aliceMeJson1 = objectMapper.readTree(aliceMe1.getResponse().getContentAsString());
        assertExactFieldSet(aliceMeJson1, b01Fixture.path("me").path("response"));
        assertExactFieldSet(aliceMeJson1.path("user"), b01Fixture.path("me").path("response").path("user"));
        UUID aliceUserId = UUID.fromString(aliceMeJson1.path("user").path("id").asText());
        UUID personalSpaceId = UUID.fromString(aliceMeJson1.path("personalSpaceId").asText());
        assertThat(aliceMeJson1.path("spaces")).hasSize(1);
        assertThat(aliceMeJson1.path("spaces").get(0).path("organizationId").isNull()).isTrue();
        assertExactFieldSet(
                aliceMeJson1.path("spaces").get(0),
                b01Fixture.path("me").path("response").path("spaces").get(0)
        );

        // Repeat /me -> identical personalSpaceId
        MvcResult aliceMe2 = mockMvc.perform(get("/api/v1/me")
                        .header("X-Dev-User-Subject", aliceSubject))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode aliceMeJson2 = objectMapper.readTree(aliceMe2.getResponse().getContentAsString());
        assertThat(aliceMeJson2.path("personalSpaceId").asText()).isEqualTo(personalSpaceId.toString());

        // 3. Create organization matching fixture schema
        String orgSlug = "acme-research-" + UUID.randomUUID().toString().substring(0, 6);
        String createOrgBody = objectMapper.writeValueAsString(Map.of(
                "name", b01Fixture.path("createOrganization").path("request").path("body").path("name").asText(),
                "slug", orgSlug
        ));
        MvcResult createOrgRes = mockMvc.perform(post("/api/v1/organizations")
                        .header("X-Request-Id", "req_create_org_01")
                        .header("X-Trace-Id", "trc_create_org_01")
                        .header("X-Dev-User-Subject", aliceSubject)
                        .header("Idempotency-Key", "idem-org-flow-001")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(createOrgBody))
                .andExpect(status().isCreated())
                .andReturn();
        JsonNode orgJson = objectMapper.readTree(createOrgRes.getResponse().getContentAsString());
        assertExactFieldSet(orgJson, b01Fixture.path("createOrganization").path("response"));
        assertRfc3339Utc(orgJson.path("createdAt").asText());
        assertRfc3339Utc(orgJson.path("updatedAt").asText());
        UUID orgId = UUID.fromString(orgJson.path("id").asText());

        // 4. List organizations and get organization
        MvcResult listOrgRes = mockMvc.perform(get("/api/v1/organizations?page=1&pageSize=20")
                        .header("X-Dev-User-Subject", aliceSubject))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode listOrgJson = objectMapper.readTree(listOrgRes.getResponse().getContentAsString());
        assertExactFieldSet(listOrgJson, b01Fixture.path("listOrganizations").path("response"));
        assertThat(listOrgJson.path("total").asInt()).isEqualTo(1);
        assertThat(listOrgJson.path("items").get(0).path("id").asText()).isEqualTo(orgId.toString());

        MvcResult getOrgRes = mockMvc.perform(get("/api/v1/organizations/" + orgId)
                        .header("X-Dev-User-Subject", aliceSubject))
                .andExpect(status().isOk())
                .andReturn();
        assertExactFieldSet(
                objectMapper.readTree(getOrgRes.getResponse().getContentAsString()),
                b01Fixture.path("getOrganization").path("response")
        );

        // 5. Empty organization spaces matches empty fixture
        MvcResult emptyOrgSpacesRes = mockMvc.perform(get("/api/v1/organizations/" + orgId + "/spaces?page=1&pageSize=20")
                        .header("X-Dev-User-Subject", aliceSubject))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode emptyOrgSpacesJson = objectMapper.readTree(emptyOrgSpacesRes.getResponse().getContentAsString());
        assertThat(emptyOrgSpacesJson).isEqualTo(b01Fixture.path("listOrganizationSpacesEmpty").path("response"));

        // 6. Create TEAM space
        String createSpaceBody = objectMapper.writeValueAsString(Map.of(
                "name", b01Fixture.path("createTeamSpace").path("request").path("body").path("name").asText(),
                "type", "TEAM",
                "organizationId", orgId.toString()
        ));
        MvcResult createSpaceRes = mockMvc.perform(post("/api/v1/spaces")
                        .header("X-Request-Id", "req_create_spc_01")
                        .header("X-Dev-User-Subject", aliceSubject)
                        .header("Idempotency-Key", "idem-spc-flow-001")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(createSpaceBody))
                .andExpect(status().isCreated())
                .andReturn();
        JsonNode teamSpaceJson = objectMapper.readTree(createSpaceRes.getResponse().getContentAsString());
        assertExactFieldSet(teamSpaceJson, b01Fixture.path("createTeamSpace").path("response"));
        assertThat(teamSpaceJson.path("ownerUserId").asText()).isEqualTo(aliceUserId.toString());
        assertThat(teamSpaceJson.path("organizationId").asText()).isEqualTo(orgId.toString());
        assertThat(teamSpaceJson.path("role").asText()).isEqualTo("OWNER");
        UUID teamSpaceId = UUID.fromString(teamSpaceJson.path("id").asText());

        // 7. Pagination boundary checks matching pagination-and-empty-states.json
        MvcResult page1 = mockMvc.perform(get("/api/v1/spaces?page=1&pageSize=1")
                        .header("X-Dev-User-Subject", aliceSubject))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode page1Json = objectMapper.readTree(page1.getResponse().getContentAsString());
        assertExactFieldSet(page1Json, paginationFixture.path("paginatedSpacesPage1Of2").path("response"));
        assertThat(page1Json.path("items")).hasSize(1);
        assertThat(page1Json.path("page").asInt()).isEqualTo(1);
        assertThat(page1Json.path("pageSize").asInt()).isEqualTo(1);
        assertThat(page1Json.path("total").asInt()).isEqualTo(2);

        MvcResult page2 = mockMvc.perform(get("/api/v1/spaces?page=2&pageSize=1")
                        .header("X-Dev-User-Subject", aliceSubject))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode page2Json = objectMapper.readTree(page2.getResponse().getContentAsString());
        assertThat(page2Json.path("items")).hasSize(1);
        assertThat(page2Json.path("items").get(0).path("id").asText()).isEqualTo(teamSpaceId.toString());
        assertThat(page2Json.path("page").asInt()).isEqualTo(2);
        assertThat(page2Json.path("total").asInt()).isEqualTo(2);

        MvcResult page3 = mockMvc.perform(get("/api/v1/spaces?page=3&pageSize=1")
                        .header("X-Dev-User-Subject", aliceSubject))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode page3Json = objectMapper.readTree(page3.getResponse().getContentAsString());
        assertThat(page3Json.path("items")).isEmpty();
        assertThat(page3Json.path("page").asInt()).isEqualTo(3);
        assertThat(page3Json.path("pageSize").asInt()).isEqualTo(1);
        assertThat(page3Json.path("total").asInt()).isEqualTo(2);

        // Invalid pageSize=101 -> 400 INVALID_ARGUMENT matching error-responses.json
        MvcResult badPageRes = mockMvc.perform(get("/api/v1/spaces?page=1&pageSize=101")
                        .header("X-Dev-User-Subject", aliceSubject))
                .andExpect(status().isBadRequest())
                .andReturn();
        JsonNode badPageJson = objectMapper.readTree(badPageRes.getResponse().getContentAsString());
        assertMatchesErrorEnvelopeSchema(badPageJson, errorFixture.path("cases").path("invalidArgument400").path("response"));
        assertThat(badPageJson.path("error").path("details").get(0).path("field").asText()).isEqualTo("pageSize");
        assertThat(badPageJson.path("error").path("details").get(0).path("reason").asText()).isEqualTo("OUT_OF_RANGE");
        assertThat(badPageJson.path("error").path("details").get(0).path("code").asText()).isEqualTo("MAX_VALUE_EXCEEDED");

        // 8. List members, add Carol as VIEWER, patch to CONTRIBUTOR, patch status to REMOVED
        MvcResult listMemRes = mockMvc.perform(get("/api/v1/spaces/" + teamSpaceId + "/members?page=1&pageSize=20")
                        .header("X-Dev-User-Subject", aliceSubject))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode listMemJson = objectMapper.readTree(listMemRes.getResponse().getContentAsString());
        assertExactFieldSet(listMemJson, b01Fixture.path("listSpaceMembers").path("response"));
        assertExactFieldSet(
                listMemJson.path("items").get(0),
                b01Fixture.path("listSpaceMembers").path("response").path("items").get(0)
        );
        assertThat(listMemJson.path("items").get(0).path("invitedBy").isNull()).isTrue();

        MvcResult addCarolRes = mockMvc.perform(post("/api/v1/spaces/" + teamSpaceId + "/members")
                        .header("X-Request-Id", "req_add_carol_01")
                        .header("X-Dev-User-Subject", aliceSubject)
                        .header("Idempotency-Key", "idem-mem-carol-001")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "userId", carolUserId.toString(),
                                "role", "VIEWER"
                        ))))
                .andExpect(status().isCreated())
                .andReturn();
        JsonNode addedCarolJson = objectMapper.readTree(addCarolRes.getResponse().getContentAsString());
        assertExactFieldSet(addedCarolJson, b01Fixture.path("addSpaceMember").path("response"));
        assertThat(addedCarolJson.path("role").asText()).isEqualTo("VIEWER");
        assertThat(addedCarolJson.path("status").asText()).isEqualTo("ACTIVE");
        assertThat(addedCarolJson.path("invitedBy").asText()).isEqualTo(aliceUserId.toString());

        // Duplicate member -> 409 CONFLICT
        MvcResult dupMemRes = mockMvc.perform(post("/api/v1/spaces/" + teamSpaceId + "/members")
                        .header("X-Dev-User-Subject", aliceSubject)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "userId", carolUserId.toString(),
                                "role", "VIEWER"
                        ))))
                .andExpect(status().isConflict())
                .andReturn();
        assertMatchesErrorEnvelopeSchema(
                objectMapper.readTree(dupMemRes.getResponse().getContentAsString()),
                errorFixture.path("cases").path("stateConflict409").path("response")
        );

        // Carol as VIEWER trying to add member -> 403 FORBIDDEN
        MvcResult carolForbiddenRes = mockMvc.perform(post("/api/v1/spaces/" + teamSpaceId + "/members")
                        .header("X-Dev-User-Subject", carolSubject)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "userId", UUID.randomUUID().toString(),
                                "role", "VIEWER"
                        ))))
                .andExpect(status().isForbidden())
                .andReturn();
        assertMatchesErrorEnvelopeSchema(
                objectMapper.readTree(carolForbiddenRes.getResponse().getContentAsString()),
                errorFixture.path("cases").path("forbidden403").path("response")
        );

        // Patch Carol role to CONTRIBUTOR
        MvcResult patchRoleRes = mockMvc.perform(patch("/api/v1/spaces/" + teamSpaceId + "/members/" + carolUserId)
                        .header("X-Dev-User-Subject", aliceSubject)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"role\":\"CONTRIBUTOR\"}"))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode patchedRoleJson = objectMapper.readTree(patchRoleRes.getResponse().getContentAsString());
        assertExactFieldSet(patchedRoleJson, b01Fixture.path("patchSpaceMemberRole").path("response"));
        assertThat(patchedRoleJson.path("role").asText()).isEqualTo("CONTRIBUTOR");
        assertThat(patchedRoleJson.path("status").asText()).isEqualTo("ACTIVE");

        // Remove Carol (status = REMOVED)
        MvcResult removeRes = mockMvc.perform(patch("/api/v1/spaces/" + teamSpaceId + "/members/" + carolUserId)
                        .header("X-Request-Id", "req_rem_carol_01")
                        .header("X-Dev-User-Subject", aliceSubject)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"REMOVED\"}"))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode removedJson = objectMapper.readTree(removeRes.getResponse().getContentAsString());
        assertExactFieldSet(removedJson, b01Fixture.path("removeSpaceMember").path("response"));
        assertThat(removedJson.path("status").asText()).isEqualTo("REMOVED");

        // Removed Carol loses access -> 404 NOT_FOUND
        MvcResult carolNotFoundRes = mockMvc.perform(get("/api/v1/spaces/" + teamSpaceId)
                        .header("X-Dev-User-Subject", carolSubject))
                .andExpect(status().isNotFound())
                .andReturn();
        assertMatchesErrorEnvelopeSchema(
                objectMapper.readTree(carolNotFoundRes.getResponse().getContentAsString()),
                errorFixture.path("cases").path("notFound404").path("response")
        );

        // 9. Verify audit_events persisted with correlation IDs
        List<Map<String, Object>> audits = jdbcTemplate.queryForList(
                "SELECT action, object_type, request_id, trace_id FROM audit_events WHERE request_id IN (?, ?, ?, ?)",
                "req_alice_me_01", "req_create_org_01", "req_create_spc_01", "req_rem_carol_01"
        );
        assertThat(audits).extracting(row -> (String) row.get("action"))
                .containsExactlyInAnyOrder(
                        "PERSONAL_SPACE_INITIALIZED",
                        "ORGANIZATION_CREATED",
                        "SPACE_CREATED",
                        "SPACE_MEMBER_REMOVED"
                );
        assertThat(audits).anySatisfy(row -> {
            assertThat(row.get("request_id")).isEqualTo("req_create_org_01");
            assertThat(row.get("trace_id")).isEqualTo("trc_create_org_01");
        });
    }

    private JsonNode loadFixture(String filename) throws Exception {
        Path fromBackend = Path.of("..", "contracts", "platform", "fixtures", filename);
        Path resolved = Files.exists(fromBackend)
                ? fromBackend
                : Path.of("contracts", "platform", "fixtures", filename);
        return objectMapper.readTree(Files.readString(resolved));
    }

    private void assertExactFieldSet(JsonNode actual, JsonNode expected) {
        Set<String> actualFields = fieldNames(actual);
        Set<String> expectedFields = fieldNames(expected);
        assertThat(actualFields).isEqualTo(expectedFields);
    }

    private void assertMatchesErrorEnvelopeSchema(JsonNode actual, JsonNode expected) {
        assertExactFieldSet(actual, expected);
        assertExactFieldSet(actual.path("error"), expected.path("error"));
        assertThat(actual.path("error").path("code").asText())
                .isEqualTo(expected.path("error").path("code").asText());
        assertThat(actual.path("error").path("requestId").asText()).isNotBlank();
        assertThat(actual.path("error").path("details").isArray()).isTrue();
    }

    private Set<String> fieldNames(JsonNode node) {
        java.util.HashSet<String> names = new java.util.HashSet<>();
        Iterator<String> it = node.fieldNames();
        while (it.hasNext()) {
            names.add(it.next());
        }
        return names;
    }

    private void assertRfc3339Utc(String timestamp) {
        assertThat(timestamp).endsWith("Z");
        Instant.parse(timestamp);
    }
}
