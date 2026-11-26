#!/usr/bin/env python3
# ==============================================================================
# RayFlow DevOps 版本控制引擎
# 一键修改前端、后端 Java pom、Compose/Helm 默认镜像 tag 及 Makefile 的发布版本号
# ==============================================================================
import os
import re
import sys
import json
import glob

VERSION_PATTERN = re.compile(
    r'^v?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$'
)

def update_file(file_path, pattern, replacement):
    if not os.path.exists(file_path):
        return False

    with open(file_path, 'r', encoding='utf-8') as f:
        content = f.read()

    new_content = re.sub(pattern, replacement, content)

    if content == new_content:
        return False

    with open(file_path, 'w', encoding='utf-8') as f:
        f.write(new_content)
    return True

def update_maven_file_version(file_path, old_version, new_version):
    """Update only versions attached to RayFlow Maven coordinates."""
    pattern = (
        r'(<groupId>\s*com\.rayflow\s*</groupId>\s*'
        r'<artifactId>\s*rayflow(?:-[A-Za-z0-9._-]+)?\s*</artifactId>\s*'
        r'<version>\s*)'
        + re.escape(old_version)
        + r'(\s*</version>)'
    )
    return update_file(file_path, pattern, fr'\g<1>{new_version}\g<2>')

def get_current_version():
    pkg_path = 'frontend/admin/package.json'
    if os.path.exists(pkg_path):
        try:
            with open(pkg_path, 'r', encoding='utf-8') as f:
                return json.load(f).get('version', '0.1.0')
        except Exception:
            pass
    return '0.1.0'

def get_current_maven_version():
    pom_path = 'backend/pom.xml'
    if os.path.exists(pom_path):
        try:
            with open(pom_path, 'r', encoding='utf-8') as f:
                content = f.read()
            # 提取项目的 <version>0.1.0-SNAPSHOT</version>
            match = re.search(r'<groupId>com\.rayflow</groupId>\s*<artifactId>rayflow</artifactId>\s*<version>([^<]+)</version>', content)
            if match:
                return match.group(1)
        except Exception:
            pass
    return '0.1.0-SNAPSHOT'

def print_usage():
    print(f"RayFlow Current Frontend Version: {get_current_version()}")
    print(f"RayFlow Current Maven Version:    {get_current_maven_version()}")
    print("\nUsage: make set-version v=<version>")
    print("Example: make set-version v=1.2.3")

def set_version(version):
    v_num = version.lstrip('v')
    print(f"🚀 [RayFlow] Aligning project version to {v_num}")

    # 1. 前端 Node package.json 版本变更
    for pkg_path in [
        'frontend/admin/package.json',
        'frontend/docs/package.json',
    ]:
        if not os.path.exists(pkg_path):
            continue
        try:
            with open(pkg_path, 'r', encoding='utf-8') as f:
                data = json.load(f)
            if data.get('version') == v_num:
                continue
            data['version'] = v_num
            with open(pkg_path, 'w', encoding='utf-8') as f:
                json.dump(data, f, indent=2, ensure_ascii=False)
                f.write('\n')
            print(f"✅ Updated: {pkg_path} ({v_num})")
        except Exception as e:
            print(f"❌ Error updating {pkg_path}: {e}")

    # 2. 后端 Maven pom.xml 版本变更
    # 只更新 com.rayflow 坐标对应的项目、父项目和内部模块版本，避免改动第三方依赖。
    old_mvn_ver = get_current_maven_version()

    pom_files = glob.glob('backend/**/pom.xml', recursive=True)
    for pom_path in pom_files:
        if update_maven_file_version(pom_path, old_mvn_ver, v_num):
            print(f"✅ Updated: {pom_path} (Maven version → {v_num})")

    # 3. Makefile set-version 帮助说明中的版本示例变更
    if update_file(
        'Makefile',
        r'make set-version v=[A-Za-z0-9][A-Za-z0-9._-]*',
        f'make set-version v={v_num}',
    ):
        print("✅ Updated: Makefile (help set-version example)")

    # 4. docker-compose.dev.yml 中的 App 版本环境变量变更
    if update_file(
        'docker-compose.dev.yml',
        r'- NEXT_PUBLIC_APP_VERSION=[A-Za-z0-9][A-Za-z0-9._-]*',
        f'- NEXT_PUBLIC_APP_VERSION={v_num}',
    ):
        print(f"✅ Updated: docker-compose.dev.yml (NEXT_PUBLIC_APP_VERSION → {v_num})")

    # 5. 生产 Compose 的应用镜像默认 tag
    if update_file(
        'deploy/docker-compose.yml',
        r'RAYFLOW_IMAGE_TAG:-[^}]+',
        f'RAYFLOW_IMAGE_TAG:-{v_num}',
    ):
        print(f"✅ Updated: deploy/docker-compose.yml (RAYFLOW_IMAGE_TAG fallback → {v_num})")

    # 6. 静态站点生产 Compose 的默认镜像 tag
    if update_file(
        'deploy/docker-compose.static.yml',
        r'RAYFLOW_STATIC_IMAGE_TAG:-[^}]+',
        f'RAYFLOW_STATIC_IMAGE_TAG:-{v_num}',
    ):
        print(f"✅ Updated: deploy/docker-compose.static.yml (RAYFLOW_STATIC_IMAGE_TAG fallback → {v_num})")

    # 7. Helm Chart 版本与默认应用镜像 tag
    if update_file(
        'deploy/helm/rayflow/Chart.yaml',
        r'(?m)^version:\s*[A-Za-z0-9][A-Za-z0-9._+-]*$',
        f'version: {v_num}',
    ):
        print(f"✅ Updated: deploy/helm/rayflow/Chart.yaml (chart version → {v_num})")
    if update_file(
        'deploy/helm/rayflow/Chart.yaml',
        r'(?m)^appVersion:\s*["\']?[A-Za-z0-9][A-Za-z0-9._+-]*["\']?$',
        f'appVersion: "{v_num}"',
    ):
        print(f"✅ Updated: deploy/helm/rayflow/Chart.yaml (appVersion → {v_num})")
    if update_file(
        'deploy/helm/rayflow/values.yaml',
        r'(?m)^  imageTag:\s*["\']?[A-Za-z0-9][A-Za-z0-9._+-]*["\']?$',
        f'  imageTag: "{v_num}"',
    ):
        print(f"✅ Updated: deploy/helm/rayflow/values.yaml (global.imageTag → {v_num})")

    # 8. 已提交的 OpenAPI 快照与生成 SDK 头部版本标记
    openapi_path = 'frontend/admin/openapi.json'
    if os.path.exists(openapi_path):
        with open(openapi_path, 'r', encoding='utf-8') as f:
            spec = json.load(f)
        if spec['info']['version'] != v_num:
            spec['info']['version'] = v_num
            with open(openapi_path, 'w', encoding='utf-8') as f:
                f.write(json.dumps(spec, indent=2, ensure_ascii=False) + '\n')
            print(f"✅ Updated: {openapi_path} (OpenAPI version → {v_num})")
    for sdk_path in glob.glob('frontend/admin/src/lib/sdk/*.ts'):
        if update_file(
            sdk_path,
            r'OpenAPI spec version: [A-Za-z0-9][A-Za-z0-9._+-]*',
            f'OpenAPI spec version: {v_num}',
        ):
            print(f"✅ Updated: {sdk_path} (SDK spec version → {v_num})")

    print(f"\n🎉 Done. RayFlow version is now successfully set to {v_num}")

if __name__ == '__main__':
    if len(sys.argv) == 1 or sys.argv[1] in {'-h', '--help'}:
        print_usage()
        sys.exit(0)
    if len(sys.argv) != 2 or not VERSION_PATTERN.fullmatch(sys.argv[1]):
        print(f"❌ Invalid version: {' '.join(sys.argv[1:])}", file=sys.stderr)
        print("Expected SemVer, for example 1.2.3 or 1.2.3-rc.1", file=sys.stderr)
        sys.exit(2)
    set_version(sys.argv[1])
