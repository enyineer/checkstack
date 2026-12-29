#!/usr/bin/env bash
# Create the git tag TAG on commit SHA of REPO, used by release.yml and
# release-candidate.yml. The API creates the ref on exactly that commit (never on
# the moving tip of a branch) and never moves an existing tag: a tag that is
# already there is fine on SHA and an error anywhere else.
#
#   TAG=v1.0.0 SHA=<commit> REPO=<owner/name> GH_TOKEN=... scripts/create-git-tag.sh
set -euo pipefail

: "${TAG:?}" "${SHA:?}" "${REPO:?}"

# `gh api` prints the error body on a 404, so trust only its exit status: a
# missing tag is an empty value, never the error text.
if ! existing="$(gh api "repos/${REPO}/git/ref/tags/${TAG}" --jq '.object.sha' 2>/dev/null)"; then
  existing=""
fi

if [ "${existing}" = "${SHA}" ]; then
  echo "${TAG} already points at ${SHA}"
elif [ -n "${existing}" ]; then
  echo "::error::${TAG} already exists at ${existing}, not at ${SHA}"
  exit 1
elif ! gh api "repos/${REPO}/git/refs" -f "ref=refs/tags/${TAG}" -f "sha=${SHA}"; then
  # The workflow token may be refused when the branch has moved on since SHA.
  echo "::error::Could not create ${TAG}. Push it yourself (git push origin ${SHA}:refs/tags/${TAG}), then re-run the failed jobs."
  exit 1
fi
