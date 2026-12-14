#!/bin/sh
# Run from a trusted machine linked to the dedicated Vercel project.
set -eu
cd "$(dirname "$0")/workshop-api"
test -f .vercel/project.json || vercel link --yes --project shenkar-etl-workshop
trap 'rm -f api/_invoice_chat.py' EXIT
cp ../invoice_chat.py api/_invoice_chat.py
vercel deploy --prod --yes
