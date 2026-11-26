package com.rayflow.server.security;

import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/** Requires a workspace permission key, or a module whose default action follows the HTTP method. */
@Target({ElementType.TYPE, ElementType.METHOD})
@Retention(RetentionPolicy.RUNTIME)
public @interface RequireWorkspacePermission {
    String value();

    /** Optional workspace selector for browser transports that cannot set request headers. */
    String tenantSlugParameter() default "";

    /** The service resolves the resource's workspace and checks permissions before using it. */
    boolean resourceWorkspace() default false;
}
