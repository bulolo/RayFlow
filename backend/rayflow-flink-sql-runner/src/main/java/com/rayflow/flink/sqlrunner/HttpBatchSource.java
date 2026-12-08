package com.rayflow.flink.sqlrunner;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.apache.flink.api.common.serialization.RuntimeContextInitializationContextAdapters;
import org.apache.flink.api.common.typeinfo.TypeInformation;
import org.apache.flink.formats.common.TimestampFormat;
import org.apache.flink.formats.json.JsonRowDataDeserializationSchema;
import org.apache.flink.streaming.api.functions.source.legacy.RichSourceFunction;
import org.apache.flink.table.api.ValidationException;
import org.apache.flink.table.data.RowData;
import org.apache.flink.table.types.logical.RowType;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.StringJoiner;
import java.util.concurrent.CancellationException;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.Flow;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.zip.GZIPInputStream;

final class HttpBatchSource extends RichSourceFunction<RowData> {

    private static final ObjectMapper JSON = new ObjectMapper()
            .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS, DeserializationFeature.USE_BIG_DECIMAL_FOR_FLOATS);

    private final HttpBatchTableSourceFactory.Settings settings;
    private final RowType rowType;
    private final TypeInformation<RowData> typeInformation;

    private volatile boolean running = true;
    private transient volatile CompletableFuture<HttpResponse<byte[]>> requestInFlight;

    HttpBatchSource(HttpBatchTableSourceFactory.Settings settings, RowType rowType,
                    TypeInformation<RowData> typeInformation) {
        this.settings = settings;
        this.rowType = rowType;
        this.typeInformation = typeInformation;
    }

    @Override
    public void run(SourceContext<RowData> context) throws Exception {
        if (!running) {
            return;
        }
        byte[] body;
        try {
            body = fetch();
        } catch (CancellationException | InterruptedException exception) {
            if (!running) {
                return;
            }
            throw exception;
        }
        if (!running) {
            return;
        }

        JsonRowDataDeserializationSchema decoder = new JsonRowDataDeserializationSchema(
                rowType, typeInformation, false, false, TimestampFormat.SQL);
        decoder.open(RuntimeContextInitializationContextAdapters.deserializationAdapter(getRuntimeContext()));

        JsonNode records = extractRecords(body, settings);
        Iterable<JsonNode> items = records.isArray() ? records : List.of(records);
        List<RowData> rows = new ArrayList<>(records.isArray() ? records.size() : 1);
        for (JsonNode record : items) {
            if (!running) {
                return;
            }
            try {
                rows.add(decoder.deserialize(JSON.writeValueAsBytes(record)));
            } catch (IOException | RuntimeException exception) {
                throw new IOException("HTTP response record " + (rows.size() + 1) + " does not match the SQL schema");
            }
        }
        for (RowData row : rows) {
            if (!running) {
                return;
            }
            synchronized (context.getCheckpointLock()) {
                context.collect(row);
            }
        }
    }

    @Override
    public synchronized void cancel() {
        running = false;
        CompletableFuture<HttpResponse<byte[]>> future = requestInFlight;
        if (future != null) {
            future.cancel(true);
        }
    }

    private byte[] fetch() throws IOException, InterruptedException {
        HttpRequest request = createRequest(settings);
        HttpClient client = HttpClient.newBuilder()
                .connectTimeout(settings.connectTimeout())
                .followRedirects(HttpClient.Redirect.NEVER)
                .build();
        CompletableFuture<HttpResponse<byte[]>> future;
        synchronized (this) {
            if (!running) {
                throw new InterruptedException("HTTP source canceled");
            }
            future = client.sendAsync(request, info -> new BoundedBodySubscriber(settings.maxBytes()));
            requestInFlight = future;
        }
        try {
            HttpResponse<byte[]> response = future.get(settings.timeout().toMillis(), TimeUnit.MILLISECONDS);
            if (!acceptsStatus(settings.status(), response.statusCode())) {
                throw new IOException("HTTP source returned status " + response.statusCode());
            }
            return decodedBody(response.body(), response.headers().firstValue("Content-Encoding").orElse("identity"),
                    settings.maxBytes());
        } catch (TimeoutException exception) {
            throw new IOException("HTTP source request timed out");
        } catch (ExecutionException exception) {
            if (exception.getCause() instanceof BodyLimitException) {
                throw new IOException("HTTP response exceeds http.response.max-bytes");
            }
            throw new IOException("HTTP source request failed (" + exception.getCause().getClass().getSimpleName() + ")");
        } finally {
            future.cancel(true);
            requestInFlight = null;
        }
    }

    static HttpRequest createRequest(HttpBatchTableSourceFactory.Settings settings) {
        URI uri = withQuery(settings.uri(), parseJson(settings.query(), "http.request.query"));
        HttpRequest.Builder request = HttpRequest.newBuilder(uri).timeout(settings.timeout());

        Iterator<Map.Entry<String, JsonNode>> headers = parseJson(settings.headers(), "http.request.headers").fields();
        while (headers.hasNext()) {
            var header = headers.next();
            request.header(header.getKey(), header.getValue().textValue());
        }
        if (!settings.username().isEmpty()) {
            String credentials = Base64.getEncoder()
                    .encodeToString((settings.username() + ":" + settings.password()).getBytes(StandardCharsets.UTF_8));
            request.header("Authorization", "Basic " + credentials);
        }
        if ("POST".equals(settings.method())) {
            var body = settings.body().isEmpty() ? HttpRequest.BodyPublishers.noBody()
                    : HttpRequest.BodyPublishers.ofString(settings.body(), StandardCharsets.UTF_8);
            request.POST(body);
        } else {
            request.GET();
        }
        return request.build();
    }

    private static URI withQuery(URI uri, JsonNode query) {
        if (query.isEmpty()) {
            return uri;
        }
        StringJoiner pairs = new StringJoiner("&");
        query.fields().forEachRemaining(pair -> {
            String key = encode(pair.getKey()) + "=";
            JsonNode value = pair.getValue();
            if (value.isArray()) {
                value.forEach(item -> pairs.add(key + encode(item.asText())));
            } else {
                pairs.add(key + encode(value.asText()));
            }
        });
        if (pairs.length() == 0) {
            return uri;
        }
        String separator = uri.getRawQuery() == null ? "?" : uri.getRawQuery().isEmpty() ? "" : "&";
        return URI.create(uri.toASCIIString() + separator + pairs);
    }

    private static String encode(String value) {
        return URLEncoder.encode(value, StandardCharsets.UTF_8)
                .replace("+", "%20").replace("*", "%2A").replace("%7E", "~");
    }

    private static boolean acceptsStatus(String expected, int status) {
        return expected.equals("2xx") ? status >= 200 && status < 300 : Integer.parseInt(expected) == status;
    }

    private static byte[] decodedBody(byte[] body, String encoding, int limit) throws IOException {
        if (encoding.equalsIgnoreCase("identity")) {
            return body;
        }
        if (!encoding.equalsIgnoreCase("gzip")) {
            throw new IOException("Unsupported HTTP response content encoding");
        }
        try (var stream = new GZIPInputStream(new ByteArrayInputStream(body))) {
            byte[] decoded = stream.readNBytes(limit + 1);
            if (decoded.length > limit) {
                throw new IOException("Decompressed HTTP response exceeds http.response.max-bytes");
            }
            return decoded;
        }
    }

    static JsonNode extractRecords(byte[] body, HttpBatchTableSourceFactory.Settings settings) throws IOException {
        JsonNode document;
        try {
            document = JSON.readTree(body);
        } catch (IOException exception) {
            throw new IOException("HTTP response is not valid JSON");
        }
        if (document == null || document.isMissingNode()) {
            throw new IOException("HTTP response is empty");
        }
        if (!settings.successPath().isEmpty()
                && !atPath(document, settings.successPath()).equals(parseJson(settings.successValue(), "success value"))) {
            throw new IOException("HTTP response did not satisfy the configured business success condition");
        }
        JsonNode records = atPath(document, settings.recordsPath());
        if (settings.singleObject()) {
            if (!records.isObject()) {
                throw new IOException("HTTP response records path must resolve to a JSON object");
            }
            return records;
        }
        if (!records.isArray()) {
            throw new IOException("HTTP response records path must resolve to a JSON array");
        }
        if (records.isEmpty() && !settings.allowEmpty()) {
            throw new IOException("HTTP response records array is empty");
        }
        if (records.size() > settings.maxRows()) {
            throw new IOException("HTTP response exceeds http.response.max-rows");
        }
        for (JsonNode item : records) {
            if (!item.isObject()) {
                throw new IOException("HTTP response records array must contain JSON objects");
            }
        }
        return records;
    }

    static void validatePath(String path) {
        if (!path.matches("\\$(\\.[A-Za-z_][A-Za-z0-9_-]*)*")) {
            throw new ValidationException("HTTP response path must be $ or a dotted path such as $.data.items");
        }
    }

    private static JsonNode atPath(JsonNode document, String path) {
        JsonNode result = document;
        for (String field : path.substring(1).split("\\.")) {
            if (!field.isEmpty()) {
                result = result.path(field);
            }
        }
        return result;
    }

    static JsonNode parseJson(String value, String option) {
        try {
            return JSON.readTree(value);
        } catch (JsonProcessingException exception) {
            throw new ValidationException(option + " must contain valid JSON");
        }
    }

    static void validateRequestJson(String headers, String query, String body) {
        JsonNode parsedHeaders = parseJson(headers, "http.request.headers");
        if (!parsedHeaders.isObject()) {
            throw new ValidationException("http.request.headers must be a JSON object");
        }
        var headerValidator = HttpRequest.newBuilder();
        parsedHeaders.fields().forEachRemaining(header -> {
            if (!header.getValue().isTextual() || "authorization".equalsIgnoreCase(header.getKey())) {
                throw new ValidationException("HTTP request headers must be strings. Use http.auth options for authorization");
            }
            try {
                headerValidator.header(header.getKey(), header.getValue().textValue());
            } catch (IllegalArgumentException exception) {
                throw new ValidationException("http.request.headers contains an invalid HTTP header");
            }
        });
        JsonNode parsedQuery = parseJson(query, "http.request.query");
        if (!parsedQuery.isObject()) {
            throw new ValidationException("http.request.query must be a JSON object");
        }
        parsedQuery.forEach(value -> {
            if (value.isArray()) {
                value.forEach(HttpBatchSource::validateQueryValue);
            } else {
                validateQueryValue(value);
            }
        });
        if (!body.isEmpty() && parseJson(body, "http.request.body").isMissingNode()) {
            throw new ValidationException("http.request.body must contain valid JSON");
        }
    }

    private static void validateQueryValue(JsonNode value) {
        if (!value.isValueNode() || value.isNull()) {
            throw new ValidationException("HTTP query parameters must be non-null JSON scalars or arrays of scalars");
        }
    }

    private static final class BodyLimitException extends IOException {}

    private static final class BoundedBodySubscriber implements HttpResponse.BodySubscriber<byte[]> {

        private final ByteArrayOutputStream body = new ByteArrayOutputStream();
        private final CompletableFuture<byte[]> result = new CompletableFuture<>();
        private final int limit;
        private Flow.Subscription subscription;

        BoundedBodySubscriber(int limit) {
            this.limit = limit;
        }

        @Override
        public CompletionStage<byte[]> getBody() {
            return result;
        }

        @Override
        public void onSubscribe(Flow.Subscription subscription) {
            this.subscription = subscription;
            subscription.request(1);
        }

        @Override
        public void onNext(List<ByteBuffer> buffers) {
            for (ByteBuffer buffer : buffers) {
                if (buffer.remaining() > limit - body.size()) {
                    result.completeExceptionally(new BodyLimitException());
                    subscription.cancel();
                    return;
                }
                byte[] chunk = new byte[buffer.remaining()];
                buffer.get(chunk);
                body.writeBytes(chunk);
            }
            subscription.request(1);
        }

        @Override
        public void onError(Throwable throwable) {
            result.completeExceptionally(throwable);
        }

        @Override
        public void onComplete() {
            result.complete(body.toByteArray());
        }
    }
}
