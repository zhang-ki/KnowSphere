package com.knowsphere.knowledgeweaver;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.content;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.method;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withStatus;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.knowsphere.shared.ApiException;
import com.knowsphere.shared.ErrorCode;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClient;

class HttpKnowledgeWeaverClientTest {

    private final ObjectMapper objectMapper = new ObjectMapper();
    private MockRestServiceServer mockServer;
    private HttpKnowledgeWeaverClient client;

    @BeforeEach
    void setUp() {
        KnowledgeWeaverProperties props = new KnowledgeWeaverProperties();
        props.setBaseUrl("http://127.0.0.1:8000/");
        RestClient.Builder builder = RestClient.builder();
        mockServer = MockRestServiceServer.bindTo(builder).build();
        client = new HttpKnowledgeWeaverClient(props, builder.build(), objectMapper);
    }

    @Test
    void sendsExactKwUrlsQueryParamsAndBodiesAcrossEvolutionEndpoints() {
        String corpusId = "11111111-1111-4111-8111-111111111111";
        String sourceId = "22222222-2222-4222-8222-222222222222";

        mockServer.expect(requestTo("http://127.0.0.1:8000/v1/sources?corpus_id=" + corpusId + "&origin_type=github"))
                .andExpect(method(HttpMethod.GET))
                .andRespond(withSuccess("[{\"id\":\"" + sourceId + "\"}]", MediaType.APPLICATION_JSON));
        List<JsonNode> sources = client.listSources(corpusId, "github");
        assertThat(sources).hasSize(1);
        assertThat(sources.get(0).path("id").asText()).isEqualTo(sourceId);
        mockServer.verify();
        mockServer.reset();

        mockServer.expect(requestTo("http://127.0.0.1:8000/v1/sources/" + sourceId
                        + "/revisions?corpus_id=" + corpusId
                        + "&limit=25&offset=10&branch=main&commit_prefix=abc1"
                        + "&since=2026-12-01&until=2026-12-09"))
                .andExpect(method(HttpMethod.GET))
                .andRespond(withSuccess("{\"source_id\":\"" + sourceId + "\",\"total_revisions\":15,\"offset\":10,\"limit\":25,\"has_more\":false,\"next_offset\":null,\"revisions\":[]}", MediaType.APPLICATION_JSON));
        JsonNode revs = client.listSourceRevisions(sourceId, corpusId, "main", "abc1", "2026-12-01", "2026-12-09", 10, 25);
        assertThat(revs.path("total_revisions").asInt()).isEqualTo(15);
        assertThat(revs.path("offset").asInt()).isEqualTo(10);
        mockServer.verify();
        mockServer.reset();

        mockServer.expect(requestTo("http://127.0.0.1:8000/v1/sources/" + sourceId + "/diff"))
                .andExpect(method(HttpMethod.POST))
                .andExpect(content().contentType(MediaType.APPLICATION_JSON))
                .andRespond(withSuccess("{\"source_id\":\"" + sourceId + "\",\"files_modified\":1}", MediaType.APPLICATION_JSON));
        JsonNode diff = client.diffSourceVersions(sourceId, Map.of("corpus_id", corpusId, "detail_level", "full"));
        assertThat(diff.path("files_modified").asInt()).isEqualTo(1);
        mockServer.verify();
        mockServer.reset();

        mockServer.expect(requestTo("http://127.0.0.1:8000/v1/outline?corpus_id=" + corpusId
                        + "&source_id=" + sourceId + "&source_ids=" + sourceId + "&max_depth=3&limit=80&path=app/auth.py"))
                .andExpect(method(HttpMethod.GET))
                .andRespond(withSuccess("{\"total_documents\":1,\"documents\":[]}", MediaType.APPLICATION_JSON));
        assertThat(client.getOutline(corpusId, sourceId, "app/auth.py", null, 3, 80).path("total_documents").asInt()).isEqualTo(1);
        mockServer.verify();
        mockServer.reset();

        mockServer.expect(requestTo("http://127.0.0.1:8000/v1/call-graph?corpus_id=" + corpusId
                        + "&source_id=" + sourceId + "&source_ids=" + sourceId + "&symbol=verify_token&direction=both&max_depth=2"))
                .andExpect(method(HttpMethod.GET))
                .andRespond(withSuccess("{\"symbol\":\"verify_token\",\"callers\":[],\"callees\":[]}", MediaType.APPLICATION_JSON));
        assertThat(client.traceCallGraph(corpusId, sourceId, "verify_token", null, "both", 2).path("symbol").asText())
                .isEqualTo("verify_token");

        mockServer.verify();
    }

    @Test
    void translatesKwErrorEnvelopesAndRedactsSecrets() {
        String corpusId = "11111111-1111-4111-8111-111111111111";
        String sourceId = "22222222-2222-4222-8222-222222222222";

        mockServer.expect(requestTo("http://127.0.0.1:8000/v1/sources/" + sourceId + "/refresh"))
                .andExpect(method(HttpMethod.POST))
                .andRespond(withStatus(HttpStatus.BAD_REQUEST)
                        .contentType(MediaType.APPLICATION_JSON)
                        .body("{\"code\":\"INVALID_INPUT\",\"message\":\"Git fetch failed with ghp_secretToken123456789\"}"));

        assertThatThrownBy(() -> client.refreshSource(sourceId, Map.of("corpus_id", corpusId, "idempotency_key", "k1")))
                .isInstanceOf(ApiException.class)
                .satisfies(ex -> {
                    ApiException apiEx = (ApiException) ex;
                    assertThat(apiEx.errorCode()).isEqualTo(ErrorCode.INVALID_ARGUMENT);
                    assertThat(apiEx.getMessage()).doesNotContain("ghp_secretToken123456789");
                    assertThat(apiEx.getMessage()).contains("[REDACTED]");
                });
        mockServer.verify();
        mockServer.reset();

        mockServer.expect(requestTo("http://127.0.0.1:8000/v1/sources/" + sourceId + "/revisions?corpus_id=" + corpusId + "&limit=50"))
                .andExpect(method(HttpMethod.GET))
                .andRespond(withStatus(HttpStatus.NOT_FOUND)
                        .contentType(MediaType.APPLICATION_JSON)
                        .body("{\"code\":\"MISSING_REFERENCE\",\"message\":\"Source not found\"}"));

        assertThatThrownBy(() -> client.listSourceRevisions(sourceId, corpusId, null, null, 50))
                .isInstanceOf(ApiException.class)
                .extracting(ex -> ((ApiException) ex).errorCode())
                .isEqualTo(ErrorCode.NOT_FOUND);

        mockServer.verify();
    }
}
