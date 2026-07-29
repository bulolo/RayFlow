package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class RuntimeVariableRendererTest {

    @Test
    void rendersWorkflowVariableDateMacros() {
        String today = LocalDate.now().format(DateTimeFormatter.ofPattern("yyyy-MM-dd"));

        String rendered = RuntimeVariableRenderer.render(
                "WHERE dt = '${run_date}'",
                Map.of("run_date", "${yyyy-MM-dd}"),
                true);

        assertThat(rendered).isEqualTo("WHERE dt = '" + today + "'");
    }

    @Test
    void rendersRelativeDateMacrosInVariables() {
        String rendered = RuntimeVariableRenderer.render(
                "CALL sys.remove_orphan_files('default.dim', '${older_than}', false, 1, 'LOCAL')",
                Map.of("older_than", "${now-1h:yyyy-MM-dd HH}:00:00"),
                true);

        assertThat(rendered).doesNotContain("${");
        assertThat(rendered).containsPattern(
                "CALL sys\\.remove_orphan_files\\('default\\.dim', '\\d{4}-\\d{2}-\\d{2} \\d{2}:00:00', false, 1, 'LOCAL'\\)");
    }

    @Test
    void rendersRelativeDateMacrosInline() {
        String tomorrow = LocalDate.now().plusDays(1).format(DateTimeFormatter.ofPattern("yyyy-MM-dd"));

        String rendered = RuntimeVariableRenderer.render(
                "WHERE dt = '${now+1d:yyyy-MM-dd}'",
                Map.of(),
                true);

        assertThat(rendered).isEqualTo("WHERE dt = '" + tomorrow + "'");
    }

    @Test
    void workflowVariablesOverrideBaseVariables() {
        String rendered = RuntimeVariableRenderer.render(
                "SELECT '${dt}'",
                Map.of("dt", "2026-07-17"),
                true);

        assertThat(rendered).isEqualTo("SELECT '2026-07-17'");
    }

    @Test
    void keepsMissingRuntimePlaceholdersWhenAllowed() {
        String rendered = RuntimeVariableRenderer.render(
                "--date ${run_date} --job ${jobId}",
                Map.of("run_date", "2026-07-17"),
                false);

        assertThat(rendered).isEqualTo("--date 2026-07-17 --job ${jobId}");
    }

    @Test
    void failsOnMissingVariablesWhenStrict() {
        assertThatThrownBy(() -> RuntimeVariableRenderer.render("SELECT ${missing}", Map.of(), true))
                .isInstanceOf(BusinessException.class)
                .hasMessageContaining("未定义的变量: ${missing}");
    }
}
