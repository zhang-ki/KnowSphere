package com.knowsphere.resource;

import com.knowsphere.shared.ApiException;
import com.knowsphere.shared.ErrorDetail;
import jakarta.annotation.PreDestroy;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.InetAddress;
import java.net.URI;
import java.net.UnknownHostException;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import org.apache.hc.client5.http.SystemDefaultDnsResolver;
import org.apache.hc.client5.http.classic.methods.HttpGet;
import org.apache.hc.client5.http.config.ConnectionConfig;
import org.apache.hc.client5.http.config.RequestConfig;
import org.apache.hc.client5.http.impl.classic.CloseableHttpClient;
import org.apache.hc.client5.http.impl.classic.HttpClients;
import org.apache.hc.client5.http.impl.io.PoolingHttpClientConnectionManagerBuilder;
import org.apache.hc.core5.http.ClassicHttpResponse;
import org.apache.hc.core5.http.ContentType;
import org.apache.hc.core5.http.config.Http1Config;
import org.apache.hc.core5.util.Timeout;
import org.jsoup.Jsoup;
import org.jsoup.nodes.Document;
import org.jsoup.nodes.Element;
import org.jsoup.safety.Safelist;
import org.springframework.stereotype.Component;

@Component
public class PublicWebPageFetcher {

    private static final int MAX_BYTES = 2 * 1024 * 1024;
    private static final int MAX_REDIRECTS = 4;
    private static final Set<Integer> REDIRECT_CODES = Set.of(301, 302, 303, 307, 308);
    private static final Safelist CONTENT_TAGS = Safelist.none().addTags(
            "article", "section", "div", "p", "h1", "h2", "h3", "h4", "h5", "h6", "pre", "code",
            "blockquote", "ul", "ol", "li", "table", "thead", "tbody", "tr", "th", "td", "br", "dl", "dt", "dd"
    );
    private final CloseableHttpClient client = HttpClients.custom()
            .setConnectionManager(PoolingHttpClientConnectionManagerBuilder.create()
                    .setDnsResolver(new SystemDefaultDnsResolver() {
                        @Override
                        public InetAddress[] resolve(String host) throws UnknownHostException {
                            return publicAddresses(host);
                        }
                    })
                    .setDefaultConnectionConfig(ConnectionConfig.custom()
                            .setConnectTimeout(Timeout.ofSeconds(4))
                            .setSocketTimeout(Timeout.ofSeconds(4))
                            .build())
                    .setConnectionFactory(new org.apache.hc.client5.http.impl.io.ManagedHttpClientConnectionFactory(
                            Http1Config.custom()
                                    .setMaxLineLength(16_384)
                                    .setMaxHeaderCount(128)
                                    .build(),
                            null,
                            null
                    ))
                    .build())
            .setDefaultRequestConfig(RequestConfig.custom()
                    .setConnectionRequestTimeout(Timeout.ofSeconds(4))
                    .setResponseTimeout(Timeout.ofSeconds(4))
                    .build())
            .disableRedirectHandling()
            .disableAutomaticRetries()
            .disableCookieManagement()
            .disableAuthCaching()
            .setUserAgent("KnowSphere Web Import")
            .build();

    public WebSnapshot fetch(String url) {
        URI current = checkedUri(url);
        long deadline = System.nanoTime() + Duration.ofSeconds(18).toNanos();
        for (int redirect = 0; redirect <= MAX_REDIRECTS; redirect++) {
            try {
                publicAddresses(current.getHost());
                URI requested = current;
                HttpGet request = new HttpGet(requested);
                request.setHeader("Accept", "text/html, application/xhtml+xml");
                FetchResult result = client.execute(request, response -> readResponse(request, response, requested, deadline));
                if (result.snapshot() != null) {
                    return result.snapshot();
                }
                current = result.redirect();
            } catch (IOException | IllegalArgumentException ex) {
                throw cannotImport("无法访问这个公开网页，请检查网址或仅保存链接。");
            }
        }
        throw cannotImport("网页跳转次数过多，请使用最终网址。");
    }

    private static FetchResult readResponse(
            HttpGet request,
            ClassicHttpResponse response,
            URI url,
            long deadline
    ) throws IOException {
        if (REDIRECT_CODES.contains(response.getCode())) {
            var location = response.getFirstHeader("Location");
            request.abort();
            if (location == null || System.nanoTime() >= deadline) {
                throw cannotImport("网页跳转失败，请检查网址。");
            }
            return new FetchResult(null, checkedUri(url.resolve(location.getValue()).toString()));
        }
        if (response.getCode() == 401 || response.getCode() == 403) {
            request.abort();
            throw cannotImport("该网页需要登录或限制访问。你可以仅保存链接。");
        }
        var entity = response.getEntity();
        if (response.getCode() != 200 || entity == null || entity.getContentType() == null) {
            request.abort();
            throw cannotImport("网页未返回可读取的正文。你可以仅保存链接。");
        }
        ContentType type = ContentType.parse(entity.getContentType());
        if (!Set.of("text/html", "application/xhtml+xml").contains(type.getMimeType())) {
            request.abort();
            throw cannotImport("只支持导入公开 HTML 网页。文件可通过上传入口添加。");
        }
        if (entity.getContentLength() > MAX_BYTES) {
            request.abort();
            throw cannotImport("网页正文超过 2 MiB，无法导入。");
        }
        InputStream stream = entity.getContent();
        boolean aborted = false;
        try {
            var bytes = new ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            for (int count; (count = stream.read(buffer)) != -1;) {
                if (bytes.size() + count > MAX_BYTES || System.nanoTime() >= deadline) {
                    aborted = true;
                    request.abort();
                    throw cannotImport("网页过大或读取超时，无法导入。");
                }
                bytes.write(buffer, 0, count);
            }
            return new FetchResult(extract(bytes.toByteArray(), type, url), null);
        } catch (IOException | RuntimeException ex) {
            if (!aborted) {
                aborted = true;
                request.abort();
            }
            throw ex;
        } finally {
            if (!aborted) {
                stream.close();
            }
        }
    }

    static WebSnapshot extract(byte[] bytes, ContentType type, URI url) throws IOException {
        String charset = type.getCharset() == null ? null : type.getCharset().name();
        Document document = Jsoup.parse(new java.io.ByteArrayInputStream(bytes), charset, url.toString());
        document.select("script, style, noscript, template, header, footer, nav, aside, form, iframe, svg, [hidden]").remove();
        Element main = document.selectFirst("main, [role=main], article");
        Element body = main != null && main.hasText() ? main : document.body();
        if (!body.hasText()) {
            throw cannotImport("没有找到可读取的网页正文。你可以仅保存链接。");
        }
        String title = document.title().isBlank() ? url.getHost() : document.title();
        String content = Jsoup.clean(body.html(), CONTENT_TAGS);
        byte[] snapshot = ("<!DOCTYPE html>\n<html><head><meta charset=\"UTF-8\"></head><body>\n"
                + content + "\n</body></html>\n").getBytes(StandardCharsets.UTF_8);
        if (snapshot.length > MAX_BYTES) {
            throw cannotImport("网页正文超过 2 MiB，无法导入。");
        }
        return new WebSnapshot(title, snapshot);
    }

    private static URI checkedUri(String url) {
        URI uri = URI.create(ResourceUrlValidator.validateWebPageUrl(url));
        int port = uri.getPort();
        int defaultPort = "https".equalsIgnoreCase(uri.getScheme()) ? 443 : 80;
        if (port != -1 && port != defaultPort) {
            throw cannotImport("网页导入仅支持 HTTP 和 HTTPS 的默认端口。");
        }
        return uri;
    }

    private static InetAddress[] publicAddresses(String host) throws UnknownHostException {
        InetAddress[] addresses = InetAddress.getAllByName(host);
        if (Arrays.stream(addresses).anyMatch(address -> !isPublicAddress(address))) {
            throw new UnknownHostException("Non-public web address");
        }
        return addresses;
    }

    static boolean isPublicAddress(InetAddress address) {
        if (address.isAnyLocalAddress() || address.isLoopbackAddress() || address.isLinkLocalAddress()
                || address.isSiteLocalAddress() || address.isMulticastAddress()) {
            return false;
        }
        byte[] bytes = address.getAddress();
        int first = Byte.toUnsignedInt(bytes[0]);
        int second = Byte.toUnsignedInt(bytes[1]);
        int third = Byte.toUnsignedInt(bytes[2]);
        if (bytes.length == 4) {
            return first != 0 && first < 224
                    && !(first == 100 && second >= 64 && second <= 127)
                    && !(first == 192 && second == 0 && (third == 0 || third == 2))
                    && !(first == 192 && second == 88 && third == 99)
                    && !(first == 198 && (second == 18 || second == 19 || second == 51 && third == 100))
                    && !(first == 203 && second == 0 && third == 113);
        }
        return (first & 0xe0) == 0x20
                && !(first == 0x20 && second == 2)
                && !(first == 0x20 && second == 1 && (third < 2 || third == 0x0d && bytes[3] == (byte) 0xb8));
    }

    private static ApiException cannotImport(String message) {
        return ApiException.invalidState(message,
                List.of(new ErrorDetail("url", "UNREADABLE_WEB_PAGE", "WEB_PAGE_IMPORT_FAILED", message)));
    }

    @PreDestroy
    void close() throws IOException {
        client.close();
    }

    public record WebSnapshot(String title, byte[] content) {
    }

    private record FetchResult(WebSnapshot snapshot, URI redirect) {
    }
}
