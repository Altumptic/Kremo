---
title: Amazon Bedrock
summary: Run Anthropic models through Bedrock with AWS credentials that fit your environment.
description: Use Bedrock API keys or the AWS credential chain, choose profiles and environment variables, enable AWS SSO refresh, and understand the current caching-disabled provider behavior.
tags: Amazon Bedrock, Anthropic models, AWS credentials, aws_auth_refresh
---

Iskro currently supports running Anthropic models through Bedrock, with caching disabled.

A Bedrock provider appears once Iskro can find AWS credentials. You can
authenticate in one of two ways:

**API key.** Set `AWS_BEARER_TOKEN_BEDROCK` to a Bedrock API key. This is the
simplest option and never expires mid-session.

**AWS credential chain (SSO, profiles, access keys).** Configure AWS the usual
way with `aws configure` or `aws configure sso`. Iskro picks up whatever the
AWS SDK credential chain resolves, including `AWS_PROFILE`, `AWS_ACCESS_KEY_ID`
/ `AWS_SECRET_ACCESS_KEY`, or an SSO session. To select a specific profile,
set `AWS_PROFILE` in your shell (`AWS_PROFILE=myprofile iskro`) or in the
top-level [`env`](/reference/environment-variables) config.

If you authenticate via AWS SSO, your session expires periodically. Set
`aws_auth_refresh` to a command that refreshes it. When Bedrock returns a
credential error, Iskro runs the command, then retries the request in place
(no duplicate messages, no manual restart):

<code-group>

```bash title="iskrorc"
# iskrorc
export AWS_PROFILE=my-sso-profile

provider add bedrock \
  --aws-auth-refresh "aws sso login --profile my-sso-profile"
provider add bedrock-europe \
  --aws-auth-refresh "aws sso login --profile my-eu-sso-profile"
```

```json title="iskro.json"
{
  "env": {
    "AWS_PROFILE": "my-sso-profile"
  },
  "providers": {
    "bedrock": {
      "aws_auth_refresh": "aws sso login --profile my-sso-profile"
    },
    "bedrock-europe": {
      "aws_auth_refresh": "aws sso login --profile my-eu-sso-profile"
    }
  }
}
```

</code-group>

```json
{
  "$schema": "https://raw.githubusercontent.com/Altumptic/Iskro/main/schema.json",
  "env": {
    "AWS_PROFILE": "my-sso-profile"
  },
  "providers": {
    "bedrock": {
      "aws_auth_refresh": "aws sso login --profile my-sso-profile"
    },
    "bedrock-europe": {
      "aws_auth_refresh": "aws sso login --profile my-eu-sso-profile"
    }
  }
}
```

- `aws_auth_refresh` — shell command run when AWS credentials expire (e.g. `aws sso login`)

