#!/usr/bin/env bash
# Called only by the master release workflow, with a registry-specific token.
set -euo pipefail
registry=$1
case "$registry" in
  https://registry.npmjs.org|https://npm.pkg.github.com) ;;
  *) echo 'Unexpected release registry' >&2; exit 2 ;;
esac
: "${NODE_AUTH_TOKEN:?missing registry credential}" "${SDK_TARBALL:?missing packed SDK}" "${RUNNER_TEMP:?}"
export NPM_CONFIG_USERCONFIG="$RUNNER_TEMP/release.npmrc" NPM_CONFIG_FETCH_RETRIES=0
printf '@koralabs:registry=%s\n//%s/:_authToken=${NODE_AUTH_TOKEN}\n' "$registry" "${registry#https://}" > "$NPM_CONFIG_USERCONFIG"
name=$(node -p "require('./package.json').name")
version=$(node -p "require('./package.json').version")
# Both registries already contain this package. An unavailable registry is not a missing version.
versions=$(npm view "$name" versions --json --registry="$registry")
present=$(jq -r --arg v "$version" 'if type != "array" then error("invalid version list") else index($v) != null end' <<<"$versions")
if [[ "$present" == true ]]; then
  integrity=$(npm view "$name@$version" dist.integrity --registry="$registry")
  expected="sha512-$(openssl dgst -sha512 -binary "$SDK_TARBALL" | openssl base64 -A)"
  [[ "$integrity" == "$expected" ]] || { echo "Different tarball already published: $name@$version on $registry" >&2; exit 1; }
  echo "Identical tarball already published: $name@$version on $registry"
else
  npm publish "$SDK_TARBALL" --ignore-scripts --access public --registry="$registry"
fi
