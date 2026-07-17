#!/usr/bin/env python3
"""Mint a RayFlow Enterprise license JWT.

Development usage:
    make dev-license

Production usage:
    make prod-license PRIVATE_KEY=/path/to/license-private.pem

The token is always signed with RS256. The backend verifies it with the embedded
RayFlow public key, so a decoded-but-unsigned payload is never trusted.
"""

from __future__ import annotations

import argparse
import os
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

try:
    import jwt  # PyJWT
except ImportError:
    sys.stderr.write("Missing PyJWT dependency. Install with: pip install pyjwt cryptography\n")
    sys.exit(1)


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Mint a RayFlow Enterprise license JWT.")
    parser.add_argument(
        "--private-key",
        default=os.environ.get("RAYFLOW_LICENSE_PRIVATE_KEY", ""),
        help="RSA private key PEM path. Falls back to ee/license-private.pem or ~/.rayflow/license-private.pem.",
    )
    parser.add_argument("--require-private-key", action="store_true", help="Kept for make target readability; RS256 always requires a private key.")
    parser.add_argument("--customer", default="RayFlow Dev", help="Customer name stored in the license.")
    parser.add_argument(
        "--features",
        default="platform_branding,advanced_scheduler,multi_tenant_admin",
        help="Comma-separated enabled feature keys.",
    )
    parser.add_argument("--ttl-days", type=int, default=365, help="License lifetime in days.")
    parser.add_argument("--sub", default="license:dev", help="JWT subject.")
    parser.add_argument("--iss", default="rayflow.cn", help="JWT issuer.")
    parser.add_argument("--installation-id", default="", help="Optional deployment binding id.")
    parser.add_argument("--env-file", default="", help="Optional .env file to update with the minted license.")
    return parser.parse_args()


def resolve_private_key(path: str) -> Path | None:
    candidates: list[Path] = []
    if path:
        candidates.append(Path(path).expanduser())
    else:
        project_root = Path(__file__).resolve().parents[1]
        candidates.extend([
            project_root / "ee" / "license-private.pem",
            Path("~/.rayflow/license-private.pem").expanduser(),
        ])
    return next((candidate for candidate in candidates if candidate.is_file()), None)


def update_env_file(env_file: str, token: str) -> None:
    path = Path(env_file)
    if not path.is_file():
        sys.stderr.write(f"Env file does not exist: {path}\n")
        sys.exit(1)

    lines = path.read_text(encoding="utf-8").splitlines()
    values = {
        "RAYFLOW_EDITION": "enterprise",
        "RAYFLOW_LICENSE_KEY": token,
    }
    seen: set[str] = set()
    updated: list[str] = []
    for line in lines:
        key = line.split("=", 1)[0] if "=" in line else ""
        if key in values:
            updated.append(f"{key}={values[key]}")
            seen.add(key)
        else:
            updated.append(line)

    insert_at = next((index + 1 for index, line in enumerate(updated) if line.startswith("SPRING_PROFILES_ACTIVE=")), 0)
    missing = [key for key in ("RAYFLOW_EDITION", "RAYFLOW_LICENSE_KEY") if key not in seen]
    for offset, key in enumerate(missing):
        updated.insert(insert_at + offset, f"{key}={values[key]}")

    path.write_text("\n".join(updated) + "\n", encoding="utf-8")


def main() -> None:
    args = parse_args()
    features = [feature.strip() for feature in args.features.split(",") if feature.strip()]
    now = datetime.now(timezone.utc)
    expires_at = now + timedelta(days=args.ttl_days)
    payload = {
        "customer": args.customer,
        "edition": "enterprise",
        "features": features,
        "installation_id": args.installation_id,
        "iss": args.iss,
        "sub": args.sub,
        "iat": int(now.timestamp()),
        "nbf": int(now.timestamp()),
        "exp": int(expires_at.timestamp()),
    }

    private_key = resolve_private_key(args.private_key)
    if private_key is None:
        sys.stderr.write("Missing RSA private key. Pass PRIVATE_KEY=... or set RAYFLOW_LICENSE_PRIVATE_KEY.\n")
        sys.exit(1)
    token = jwt.encode(payload, private_key.read_bytes(), algorithm="RS256")
    signer = str(private_key)

    if args.env_file:
        update_env_file(args.env_file, token)

    sys.stderr.write("License minted\n")
    sys.stderr.write(f"  customer : {args.customer}\n")
    sys.stderr.write(f"  features : {features}\n")
    sys.stderr.write("  algorithm: RS256\n")
    sys.stderr.write(f"  signer   : {signer}\n")
    sys.stderr.write(f"  install  : {args.installation_id or '(unbound / floating)'}\n")
    sys.stderr.write(f"  issued   : {now.isoformat()}\n")
    sys.stderr.write(f"  expires  : {expires_at.isoformat()}\n")
    sys.stdout.write(token + "\n")


if __name__ == "__main__":
    main()
