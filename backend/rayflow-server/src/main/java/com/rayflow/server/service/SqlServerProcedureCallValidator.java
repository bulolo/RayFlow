package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

final class SqlServerProcedureCallValidator {
    private static final String IDENT = "(?:\\[([A-Za-z_][A-Za-z_0-9$#@]*)\\]|([A-Za-z_][A-Za-z_0-9$#@]*))";
    private static final Pattern CALL = Pattern.compile("(?is)^\\s*EXEC(?:UTE)?\\s+" + IDENT + "(?:\\s*\\.\\s*" + IDENT + ")?\\s*;?\\s*$");
    private SqlServerProcedureCallValidator() { }

    static String validateAndGetCall(String rawSql) {
        String sql = rawSql == null ? "" : rawSql;
        Matcher matcher = CALL.matcher(sql);
        if (sql.length() > 20000 || !matcher.matches()) throw invalid("仅允许执行单条、不带参数的 EXEC [schema].[procedure]");
        String first = first(matcher.group(1), matcher.group(2));
        String schema;
        String procedure;
        if (matcher.group(3) == null && matcher.group(4) == null) {
            schema = "dbo";
            procedure = first;
        } else {
            schema = first;
            procedure = first(matcher.group(3), matcher.group(4));
        }
        if ("sys".equalsIgnoreCase(schema) || procedure == null) throw invalid("系统存储过程不允许通过此模式执行");
        return "[" + schema.replace("]", "]]" ) + "].[" + procedure.replace("]", "]]" ) + "]";
    }

    private static String first(String one, String two) { return one != null ? one : two; }
    private static BusinessException invalid(String message) { return new BusinessException(ResultCode.BAD_REQUEST.getCode(), message); }
}
