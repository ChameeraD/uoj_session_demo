#!/bin/bash
set -e

# Configuration
API_URL="https://z09d2cqiea.execute-api.ap-southeast-1.amazonaws.com/dev"
CLIENT_ID="47epbd6jm9aktfblhmuhqg7iej"
USER_POOL_ID="ap-southeast-1_VJg4JLFe2"
REGION="ap-southeast-1"
EMAIL="YOUR_EMAIL_HERE"
PASSWORD="Abcd1234"

# File to upload (pass as argument or default to sample)
FILE_PATH="${1:-}"
CONTENT_TYPE="${2:-text/plain}"
EVENT_ID="${3:-event-1}"

if [ -z "$FILE_PATH" ]; then
  echo "No file provided. Creating a sample feedback file..."
  FILE_PATH="/tmp/sample-feedback.txt"
  cat > "$FILE_PATH" <<'SAMPLE'
The event was well-organized and the speakers were knowledgeable.
However, the venue was too small for the number of attendees.
The networking session was the highlight of the event.
Food and beverages could have been better.
Overall, I would attend again next year.
SAMPLE
fi

FILE_NAME=$(basename "$FILE_PATH")

echo "=== Step 1: Sign up user ==="
aws cognito-idp sign-up \
  --client-id "$CLIENT_ID" \
  --username "$EMAIL" \
  --password "$PASSWORD" \
  --region "$REGION" \
  --output json 2>/dev/null && echo "User created." || echo "User may already exist, continuing..."

echo ""
echo "=== Step 2: Confirm user ==="
aws cognito-idp admin-confirm-sign-up \
  --user-pool-id "$USER_POOL_ID" \
  --username "$EMAIL" \
  --region "$REGION" \
  --output json 2>/dev/null && echo "User confirmed." || echo "User may already be confirmed, continuing..."

echo ""
echo "=== Step 3: Get auth token ==="
AUTH_RESULT=$(aws cognito-idp initiate-auth \
  --client-id "$CLIENT_ID" \
  --auth-flow USER_PASSWORD_AUTH \
  --auth-parameters "USERNAME=$EMAIL,PASSWORD=$PASSWORD" \
  --region "$REGION" \
  --output json)

ID_TOKEN=$(echo "$AUTH_RESULT" | grep -o '"IdToken": "[^"]*"' | cut -d'"' -f4)

if [ -z "$ID_TOKEN" ]; then
  echo "Failed to get auth token."
  echo "$AUTH_RESULT"
  exit 1
fi
echo "Got auth token."

echo ""
echo "=== Step 4: Initiate upload ==="
INITIATE_RESULT=$(curl -s -X POST "$API_URL/uploads/initiate" \
  -H "Authorization: Bearer $ID_TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"fileName\":\"$FILE_NAME\",\"contentType\":\"$CONTENT_TYPE\",\"eventId\":\"$EVENT_ID\"}")

echo "$INITIATE_RESULT" | python3 -m json.tool 2>/dev/null || echo "$INITIATE_RESULT"

UPLOAD_URL=$(echo "$INITIATE_RESULT" | python3 -c "import sys,json; print(json.load(sys.stdin)['uploadUrl'])" 2>/dev/null)
JOB_ID=$(echo "$INITIATE_RESULT" | python3 -c "import sys,json; print(json.load(sys.stdin)['jobId'])" 2>/dev/null)

if [ -z "$UPLOAD_URL" ] || [ -z "$JOB_ID" ]; then
  echo "Failed to get upload URL or job ID."
  exit 1
fi

echo ""
echo "=== Step 5: Upload file ==="
HTTP_STATUS=$(curl -s -o /dev/null -w "%{http_code}" -X PUT "$UPLOAD_URL" \
  -H "Content-Type: $CONTENT_TYPE" \
  --data-binary "@$FILE_PATH")

if [ "$HTTP_STATUS" = "200" ]; then
  echo "File uploaded successfully."
else
  echo "Upload failed with status: $HTTP_STATUS"
  exit 1
fi

echo ""
echo "=== Step 6: Poll job status ==="
for i in $(seq 1 12); do
  sleep 5
  STATUS_RESULT=$(curl -s "$API_URL/jobs/$JOB_ID" \
    -H "Authorization: Bearer $ID_TOKEN")
  STATUS=$(echo "$STATUS_RESULT" | python3 -c "import sys,json; print(json.load(sys.stdin).get('status','UNKNOWN'))" 2>/dev/null)
  echo "Attempt $i: Status = $STATUS"

  if [ "$STATUS" = "COMPLETED" ] || [ "$STATUS" = "FAILED" ]; then
    break
  fi
done

echo ""
echo "=== Step 7: Get results ==="
RESULT=$(curl -s "$API_URL/jobs/$JOB_ID/result" \
  -H "Authorization: Bearer $ID_TOKEN")

echo "$RESULT" | python3 -m json.tool 2>/dev/null || echo "$RESULT"
