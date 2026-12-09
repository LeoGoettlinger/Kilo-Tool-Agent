#!/usr/bin/env bash

configure_certificate() {
  if [[ -z "$OSX_BUILD_CERTIFICATE_BASE64" && -z "$OSX_P12_PASSWORD" ]]; then
    echo 'macOS signing certificate inputs unset; skipping certificate import.'
    return
  fi
  if [[ -z "$OSX_BUILD_CERTIFICATE_BASE64" || -z "$OSX_P12_PASSWORD" ]]; then
    echo 'Partial macOS signing certificate configuration: require both inputs or neither.'
    return 1
  fi

  local certificate_path="$RUNNER_TEMP/build_certificate.p12"
  local keychain_path="$RUNNER_TEMP/app-signing.keychain-db"
  (umask 077; printf '%s' "$OSX_BUILD_CERTIFICATE_BASE64" | base64 --decode > "$certificate_path")
  security create-keychain -p "$GITHUB_RUN_ID" "$keychain_path"
  security set-keychain-settings -lut 21600 "$keychain_path"
  security unlock-keychain -p "$GITHUB_RUN_ID" "$keychain_path"
  security import "$certificate_path" -P "$OSX_P12_PASSWORD" -A -t cert -f pkcs12 -k "$keychain_path"
  rm -f "$certificate_path"
  security set-key-partition-list -S apple-tool:,apple: -k "$GITHUB_RUN_ID" "$keychain_path"
  security list-keychain -d user -s "$keychain_path"
  APPLE_SIGNING_IDENTITY=$(security find-identity -v -p codesigning "$keychain_path" | sed -n 's/.*"\(Developer ID Application:[^"]*\)".*/\1/p' | head -n 1)
  if [[ -z "$APPLE_SIGNING_IDENTITY" ]]; then
    echo 'Unable to find a Developer ID Application identity in the imported keychain.'
    security find-identity -v -p codesigning "$keychain_path" || true
    return 1
  fi
  export APPLE_SIGNING_IDENTITY
}

configure_notarization() {
  local required=(OSX_NOTARIZATION_KEY OSX_NOTARIZATION_KEY_ID OSX_NOTARIZATION_KEY_ISSUER)
  local missing=()
  local name
  for name in "${required[@]}"; do
    if [[ -z "${!name}" ]]; then missing+=("$name"); fi
  done
  if [[ "${#missing[@]}" -eq "${#required[@]}" ]]; then
    echo 'macOS notarization inputs unset; skipping notarization key setup.'
    return
  fi
  if [[ "${#missing[@]}" -ne 0 ]]; then
    echo "Partial macOS notarization configuration. Missing: ${missing[*]}"
    return 1
  fi
  APPLE_API_KEY="$RUNNER_TEMP/notarization.key"
  (umask 077; printf '%s' "$OSX_NOTARIZATION_KEY" > "$APPLE_API_KEY")
  export APPLE_API_KEY APPLE_API_KEY_ID="$OSX_NOTARIZATION_KEY_ID" APPLE_API_ISSUER="$OSX_NOTARIZATION_KEY_ISSUER"
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
  set -euo pipefail
  cleanup() {
    rm -f "$RUNNER_TEMP/build_certificate.p12" "$RUNNER_TEMP/notarization.key"
    security delete-keychain "$RUNNER_TEMP/app-signing.keychain-db"
  }
  trap cleanup EXIT
  configure_certificate
  configure_notarization
  unset OSX_BUILD_CERTIFICATE_BASE64 OSX_P12_PASSWORD OSX_NOTARIZATION_KEY OSX_NOTARIZATION_KEY_ID OSX_NOTARIZATION_KEY_ISSUER
  bash -ec "$1"
fi
