package com.rayflow.flink.sqlrunner;

import org.apache.flink.configuration.ConfigOption;
import org.apache.flink.configuration.ConfigOptions;
import org.apache.flink.table.connector.sink.DynamicTableSink;
import org.apache.flink.table.factories.DynamicTableSinkFactory;
import org.apache.flink.table.factories.FactoryUtil;

import java.util.Set;

public final class PreviewDynamicTableSinkFactory implements DynamicTableSinkFactory {

    static final String IDENTIFIER = "rayflow-preview";
    static final ConfigOption<Integer> LIMIT = ConfigOptions.key("limit").intType().defaultValue(50);
    static final ConfigOption<String> PREVIEW_TYPE = ConfigOptions.key("preview-type").stringType().defaultValue("SINK_TABLE");
    static final ConfigOption<String> CALLBACK_URL = ConfigOptions.key("callback-url").stringType().noDefaultValue();
    static final ConfigOption<String> CALLBACK_TOKEN = ConfigOptions.key("callback-token").stringType().defaultValue("");

    @Override
    public DynamicTableSink createDynamicTableSink(Context context) {
        FactoryUtil.TableFactoryHelper helper = FactoryUtil.createTableFactoryHelper(this, context);
        helper.validate();
        return new PreviewDynamicTableSink(
                context.getCatalogTable().getResolvedSchema(),
                helper.getOptions().get(LIMIT),
                helper.getOptions().get(PREVIEW_TYPE), helper.getOptions().get(CALLBACK_URL),
                helper.getOptions().get(CALLBACK_TOKEN)
        );
    }

    @Override
    public String factoryIdentifier() {
        return IDENTIFIER;
    }

    @Override
    public Set<ConfigOption<?>> requiredOptions() {
        return Set.of();
    }

    @Override
    public Set<ConfigOption<?>> optionalOptions() {
        return Set.of(LIMIT, PREVIEW_TYPE, CALLBACK_URL, CALLBACK_TOKEN);
    }
}
