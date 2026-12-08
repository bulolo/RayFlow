package com.rayflow.flink.sqlrunner;

import org.apache.flink.configuration.ConfigOption;
import org.apache.flink.configuration.ConfigOptions;
import org.apache.flink.configuration.ReadableConfig;
import org.apache.flink.api.common.typeinfo.TypeInformation;
import org.apache.flink.legacy.table.connector.source.SourceFunctionProvider;
import org.apache.flink.table.api.ValidationException;
import org.apache.flink.table.connector.ChangelogMode;
import org.apache.flink.table.connector.source.DynamicTableSource;
import org.apache.flink.table.connector.source.ScanTableSource;
import org.apache.flink.table.data.RowData;
import org.apache.flink.table.factories.DynamicTableSourceFactory;
import org.apache.flink.table.factories.FactoryUtil;
import org.apache.flink.table.types.DataType;
import org.apache.flink.table.types.logical.RowType;

import java.io.Serializable;
import java.net.URI;
import java.time.Duration;
import java.util.Locale;
import java.util.Set;

public final class HttpBatchTableSourceFactory implements DynamicTableSourceFactory {

    private static final ConfigOption<String> URL = ConfigOptions.key("http.url").stringType().noDefaultValue();
    private static final ConfigOption<String> METHOD = text("http.method", "GET");
    private static final ConfigOption<String> HEADERS = text("http.request.headers", "{}");
    private static final ConfigOption<String> QUERY = text("http.request.query", "{}");
    private static final ConfigOption<String> BODY = text("http.request.body", "");
    private static final ConfigOption<String> AUTH_TYPE = text("http.auth.type", "none");
    private static final ConfigOption<String> USERNAME = text("http.auth.username", "");
    private static final ConfigOption<String> PASSWORD = text("http.auth.password", "");
    private static final ConfigOption<String> STATUS = text("http.response.status", "2xx");
    private static final ConfigOption<String> RECORD_PATH = text("http.response.records.path", "$");
    private static final ConfigOption<String> RECORD_MODE = text("http.response.records.mode", "array");
    private static final ConfigOption<String> SUCCESS_PATH = text("http.response.success.path", "");
    private static final ConfigOption<String> SUCCESS_VALUE = text("http.response.success.value", "");
    private static final ConfigOption<String> EMPTY_POLICY = text("http.response.empty-policy", "error");
    private static final ConfigOption<Duration> CONNECT_TIMEOUT = ConfigOptions.key("http.connect.timeout")
            .durationType().defaultValue(Duration.ofSeconds(10));
    private static final ConfigOption<Duration> TIMEOUT = ConfigOptions.key("http.request.timeout")
            .durationType().defaultValue(Duration.ofSeconds(30));
    private static final ConfigOption<Integer> MAX_BYTES = ConfigOptions.key("http.response.max-bytes")
            .intType().defaultValue(8 * 1024 * 1024);
    private static final ConfigOption<Integer> MAX_ROWS = ConfigOptions.key("http.response.max-rows")
            .intType().defaultValue(100_000);

    @Override
    public String factoryIdentifier() {
        return "rayflow-http-batch";
    }

    @Override
    public Set<ConfigOption<?>> requiredOptions() {
        return Set.of(URL);
    }

    @Override
    public Set<ConfigOption<?>> optionalOptions() {
        return Set.of(METHOD, HEADERS, QUERY, BODY, AUTH_TYPE, USERNAME, PASSWORD, STATUS,
                RECORD_PATH, RECORD_MODE, SUCCESS_PATH, SUCCESS_VALUE, EMPTY_POLICY,
                CONNECT_TIMEOUT, TIMEOUT, MAX_BYTES, MAX_ROWS);
    }

    @Override
    public DynamicTableSource createDynamicTableSource(Context context) {
        FactoryUtil.TableFactoryHelper helper = FactoryUtil.createTableFactoryHelper(this, context);
        helper.validate();
        Settings settings = readSettings(helper.getOptions());
        return new HttpTableSource(context.getCatalogTable().getResolvedSchema().toPhysicalRowDataType(), settings);
    }

    static Settings readSettings(ReadableConfig config) {
        URI uri;
        try {
            uri = URI.create(config.get(URL));
        } catch (IllegalArgumentException exception) {
            throw new ValidationException("http.url must be a valid HTTP(S) URL");
        }
        require(("https".equalsIgnoreCase(uri.getScheme()) || "http".equalsIgnoreCase(uri.getScheme()))
                        && uri.getHost() != null && uri.getUserInfo() == null && uri.getFragment() == null,
                "http.url must be an HTTP(S) URL without credentials or a fragment");
        String method = config.get(METHOD).toUpperCase(Locale.ROOT);
        require(Set.of("GET", "POST").contains(method), "http.method must be GET or POST");
        require(!"GET".equals(method) || config.get(BODY).isEmpty(), "GET cannot use http.request.body");
        String authType = config.get(AUTH_TYPE).toLowerCase(Locale.ROOT);
        String username = config.get(USERNAME);
        String password = config.get(PASSWORD);
        require(Set.of("none", "basic").contains(authType), "http.auth.type must be none or basic");
        if ("basic".equals(authType)) {
            require("https".equalsIgnoreCase(uri.getScheme()), "Basic Auth requires an HTTPS URL");
            require(!username.isEmpty() && !password.isEmpty(), "Basic Auth requires a username and password");
            require(!username.contains(":") && username.chars().noneMatch(Character::isISOControl)
                            && password.chars().noneMatch(Character::isISOControl),
                    "Basic Auth credentials contain unsupported characters");
        } else {
            require(username.isEmpty() && password.isEmpty(), "Basic Auth fields require http.auth.type=basic");
        }
        String status = config.get(STATUS);
        require(status.equals("2xx") || status.matches("2[0-9]{2}"), "http.response.status must be 2xx or a 2xx code");
        String recordsMode = config.get(RECORD_MODE);
        require(Set.of("array", "object").contains(recordsMode), "http.response.records.mode must be array or object");
        String emptyPolicy = config.get(EMPTY_POLICY);
        require(Set.of("error", "allow").contains(emptyPolicy), "http.response.empty-policy must be error or allow");

        String successPath = config.get(SUCCESS_PATH);
        String successValue = config.get(SUCCESS_VALUE);
        require(successPath.isEmpty() == successValue.isEmpty(), "Configure both HTTP business success options together");
        HttpBatchSource.validatePath(config.get(RECORD_PATH));
        if (!successPath.isEmpty()) {
            HttpBatchSource.validatePath(successPath);
            require(HttpBatchSource.parseJson(successValue, "http.response.success.value").isValueNode(),
                    "http.response.success.value must be a JSON scalar");
        }
        HttpBatchSource.validateRequestJson(config.get(HEADERS), config.get(QUERY), config.get(BODY));
        Duration connectTimeout = config.get(CONNECT_TIMEOUT);
        Duration timeout = config.get(TIMEOUT);
        require(connectTimeout.toMillis() > 0 && timeout.toMillis() > 0, "HTTP timeouts must be at least 1 ms");
        int maxBytes = config.get(MAX_BYTES);
        int maxRows = config.get(MAX_ROWS);
        require(maxBytes > 0 && maxBytes <= 64 * 1024 * 1024, "http.response.max-bytes must be between 1 and 67108864");
        require(maxRows > 0, "http.response.max-rows must be positive");

        return new Settings(uri, method, config.get(HEADERS), config.get(QUERY), config.get(BODY),
                username, password, status, config.get(RECORD_PATH), "object".equals(recordsMode),
                successPath, successValue, "allow".equals(emptyPolicy), connectTimeout, timeout, maxBytes, maxRows);
    }

    private static ConfigOption<String> text(String key, String defaultValue) {
        return ConfigOptions.key(key).stringType().defaultValue(defaultValue);
    }

    private static void require(boolean condition, String message) {
        if (!condition) {
            throw new ValidationException(message);
        }
    }

    record Settings(URI uri, String method, String headers, String query, String body,
                    String username, String password, String status, String recordsPath,
                    boolean singleObject, String successPath, String successValue, boolean allowEmpty,
                    Duration connectTimeout, Duration timeout, int maxBytes, int maxRows) implements Serializable {}

    private record HttpTableSource(DataType rowDataType, Settings settings) implements ScanTableSource {
        @Override
        public ChangelogMode getChangelogMode() {
            return ChangelogMode.insertOnly();
        }

        @Override
        public ScanRuntimeProvider getScanRuntimeProvider(ScanContext context) {
            TypeInformation<RowData> typeInfo = context.createTypeInformation(rowDataType);
            return SourceFunctionProvider.of(new HttpBatchSource(settings, (RowType) rowDataType.getLogicalType(), typeInfo),
                    true, 1);
        }

        @Override
        public DynamicTableSource copy() {
            return new HttpTableSource(rowDataType, settings);
        }

        @Override
        public String asSummaryString() {
            return "RayFlow bounded HTTP source";
        }
    }
}
