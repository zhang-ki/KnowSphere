package com.knowsphere.resource;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.knowsphere.shared.ApiException;
import java.net.InetAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import org.apache.hc.core5.http.ContentType;
import org.junit.jupiter.api.Test;

class PublicWebPageFetcherTest {

    @Test
    void keepsMainTextAndCodeWithoutActiveContent() throws Exception {
        var snapshot = PublicWebPageFetcher.extract("""
                <html><head><title>Public reference</title></head>
                <body><nav>Menu</nav><main><h1>Usage</h1><p>Visible paragraph.</p>
                <pre><code>print("example")</code></pre>
                <script>not part of the article</script><iframe src="/other"></iframe>
                </main><footer>Site footer</footer></body></html>
                """.getBytes(StandardCharsets.UTF_8), ContentType.TEXT_HTML, URI.create("https://example.com/"));
        assertThat(snapshot.title()).isEqualTo("Public reference");
        assertThat(new String(snapshot.content(), StandardCharsets.UTF_8))
                .contains("<h1>Usage</h1>", "Visible paragraph.", "print(\"example\")")
                .doesNotContain("Menu", "Site footer", "<script", "<iframe");
    }

    @Test
    void rejectsLocalOrPrivateTargetsAndNonstandardPorts() throws Exception {
        var fetcher = new PublicWebPageFetcher();
        try {
            assertThatThrownBy(() -> fetcher.fetch("http://127.0.0.1/")).isInstanceOf(ApiException.class);
            assertThatThrownBy(() -> fetcher.fetch("https://example.com:8443/")).isInstanceOf(ApiException.class);
            for (String blocked : new String[] {"10.0.0.1", "169.254.169.254", "100.64.0.1", "fd00::1", "::ffff:127.0.0.1"}) {
                assertThat(PublicWebPageFetcher.isPublicAddress(InetAddress.getByName(blocked))).isFalse();
            }
        } finally {
            fetcher.close();
        }
    }
}
