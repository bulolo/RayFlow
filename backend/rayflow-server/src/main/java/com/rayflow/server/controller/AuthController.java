package com.rayflow.server.controller;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.R;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.model.request.auth.ChangePasswordRequest;
import com.rayflow.server.model.request.auth.LoginRequest;
import com.rayflow.server.model.response.auth.LoginResponse;
import com.rayflow.server.model.response.auth.UserProfile;
import com.rayflow.server.model.entity.User;
import com.rayflow.server.service.JwtService;
import com.rayflow.server.service.UserService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpServletRequest;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.Authentication;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseCookie;
import org.springframework.security.web.csrf.CsrfToken;

import java.time.LocalDateTime;

/**
 * 认证接口
 */
@Tag(name = "Auth")
@RestController
@RequestMapping("/api/auth")
@RequiredArgsConstructor
public class AuthController {

    private final UserService userService;
    private final PasswordEncoder passwordEncoder;
    private final JwtService jwtService;

    @Operation(summary = "登录", operationId = "login")
    @PostMapping("/login")
    public R<LoginResponse> login(
            @Valid @RequestBody LoginRequest request,
            HttpServletRequest httpRequest,
            HttpServletResponse response) {
        User user = userService.findActiveByUsernameOrEmail(request.getUsername());
        if (user == null || !passwordEncoder.matches(request.getPassword(), user.getPassword())) {
            throw new BusinessException(ResultCode.UNAUTHORIZED);
        }

        LocalDateTime lastLoginAt = LocalDateTime.now();
        user.setLastLoginAt(lastLoginAt);
        userService.updateLastLoginAt(user.getId(), lastLoginAt);

        String token = jwtService.generateToken(user.getUsername(), user.getRole());
        response.addHeader(HttpHeaders.SET_COOKIE,
                authCookie(token, jwtService.getExpirationMs() / 1000, isSecure(httpRequest)).toString());
        return R.ok(LoginResponse.builder()
                .token(token)
                .tokenType("Bearer")
                .expiresIn(jwtService.getExpirationMs() / 1000)
                .user(UserProfile.from(user))
                .build());
    }

    @Operation(summary = "当前用户", operationId = "getCurrentUser")
    @GetMapping("/me")
    public R<UserProfile> me(Authentication authentication) {
        if (authentication == null || !authentication.isAuthenticated()) {
            throw new BusinessException(ResultCode.UNAUTHORIZED);
        }
        User user = userService.findActiveByUsername(authentication.getName());
        if (user == null) {
            throw new BusinessException(ResultCode.UNAUTHORIZED);
        }
        return R.ok(UserProfile.from(user));
    }

    @Operation(summary = "修改当前用户密码", operationId = "changeCurrentUserPassword")
    @PostMapping("/password")
    public R<Void> changePassword(
            Authentication authentication,
            @Valid @RequestBody ChangePasswordRequest request) {
        if (authentication == null || !authentication.isAuthenticated()) {
            throw new BusinessException(ResultCode.UNAUTHORIZED);
        }
        User user = userService.findActiveByUsername(authentication.getName());
        if (user == null) {
            throw new BusinessException(ResultCode.UNAUTHORIZED);
        }
        if (!passwordEncoder.matches(request.getCurrentPassword(), user.getPassword())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "当前密码不正确");
        }
        user.setPassword(passwordEncoder.encode(request.getNewPassword()));
        userService.updateById(user);
        return R.ok();
    }

    @Operation(hidden = true)
    @GetMapping("/csrf")
    public CsrfToken csrf(CsrfToken csrfToken) {
        return csrfToken;
    }

    @Operation(summary = "退出登录", operationId = "logout")
    @PostMapping("/logout")
    public R<Void> logout(HttpServletRequest request, HttpServletResponse response) {
        response.addHeader(HttpHeaders.SET_COOKIE, authCookie("", 0, isSecure(request)).toString());
        return R.ok();
    }

    private ResponseCookie authCookie(String value, long maxAgeSeconds, boolean secure) {
        return ResponseCookie.from("rf_token", value)
                .httpOnly(true)
                .secure(secure)
                .sameSite("Lax")
                .path("/")
                .maxAge(maxAgeSeconds)
                .build();
    }

    private boolean isSecure(HttpServletRequest request) {
        return request.isSecure() || "https".equalsIgnoreCase(request.getHeader("X-Forwarded-Proto"));
    }
}
