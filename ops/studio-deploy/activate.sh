#!/bin/sh
# 从标准输入解包已通过 CI 的静态站。在同一文件系统内切换链接。
set -eu
sha=${1:?需要提交 SHA}
case "$sha" in
  *[!0-9a-f]*|'') exit 2 ;;
esac
[ "${#sha}" -eq 40 ] || exit 2
root=${STUDIO_RELEASE_ROOT:-/srv/bafang-studio}
cd "$root"
mkdir -p releases
release=$(mktemp -d "releases/$sha.XXXXXXXX")
cleanup() {
  if [ -n "$release" ]; then rm -rf -- "$release"; fi
}
trap cleanup EXIT
tar -xzf - --no-same-owner --no-same-permissions -C "$release"
test -s "$release/index.html"
test -d "$release/assets"
chmod -R a+rX "$release"
# 将待切换的临时链接放在独立目录，避免失败重试和并发切换混用。
ln -s "$release" "$release/next"
mv -Tf -- "$release/next" current
release=''
