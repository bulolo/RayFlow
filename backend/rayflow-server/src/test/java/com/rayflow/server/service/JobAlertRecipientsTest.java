package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.*;

class JobAlertRecipientsTest {
    @Test
    void acceptsOneOrMoreRecipientsAndNormalizesSeparators() {
        assertThat(JobAlertRecipients.parse("zhangsan，lisi; zhangsan\nou_user"))
                .containsExactly("zhangsan", "lisi", "ou_user");
        assertThat(JobAlertRecipients.normalize(null)).isEmpty();
        assertThat(JobAlertRecipients.normalize("@zhangsan,zhangsan,@lisi")).isEqualTo("zhangsan,lisi");
        assertThat(JobAlertRecipients.normalize("13800000000")).isEqualTo("13800000000");
    }

    @Test
    void rejectsMarkupAllMentionsAndOversizedLists() {
        for (String invalid : new String[] {"<at user_id=\"all\">", "@all", "ALL", "x".repeat(2049),
                java.util.stream.IntStream.range(0,51).mapToObj(i -> "u" + i).collect(java.util.stream.Collectors.joining(","))}) {
            assertThatThrownBy(() -> JobAlertRecipients.parse(invalid)).isInstanceOf(BusinessException.class);
        }
    }
}
