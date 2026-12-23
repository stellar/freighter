#!/bin/sh
# Abort the commit if the key extraction fails; without this the failure
# was masked by the git add below always succeeding.
set -e

yarn translations:extract
git add extension/src/popup/locales/