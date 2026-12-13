# TrustGuard — Cloud Operations

TrustGuard is a small PHP, MySQL, and vanilla JavaScript application for accounts and deployment-request tracking. It includes account registration, sign-in/out, private per-user requests, CSV export, filters, sample security findings, and a responsive dashboard.

> **Integration status:** AWS, CI/CD execution, and vulnerability scanning are not connected to the application. A deployment request is stored in MySQL; it does not deploy software or call an AWS account. The AWS and CI/CD sections below explain how to host this application and set up a separate deployment pipeline. Do not enter cloud credentials in the browser.

## Quick connection check

After starting the PHP server and importing `database.sql`, open `http://localhost/trustguard/api.php?action=health`. A successful response is `{"status":"ok","database":"connected"}`. If it returns HTTP 500, inspect the PHP/Apache error log; the endpoint does not expose database credentials or raw errors. This endpoint checks connectivity only and does not confirm that every table or application feature is correct.

## Requirements

- Windows with XAMPP (Apache, PHP 8.1+, MySQL or MariaDB)
- PHP extensions `pdo_mysql`, `mbstring`, and `session` enabled
- A modern browser
- For AWS hosting: an AWS account, AWS CLI v2, and (for the example pipeline) a GitHub repository

## Run locally with XAMPP

1. Copy the project folder to `C:\xampp\htdocs\trustguard`.
2. Open the XAMPP Control Panel and start **Apache** and **MySQL**.
3. Visit `http://localhost/phpmyadmin`.
4. Select **Import**, choose `database.sql` from this folder, and select **Go**. This creates the `trustguard` database and its `users` and `deployment_requests` tables.
5. If your MySQL account is not the XAMPP default (`root` with an empty password), configure the database connection before opening the app:
   - Set `TRUSTGUARD_DB_HOST`, `TRUSTGUARD_DB_PORT`, `TRUSTGUARD_DB_NAME`, `TRUSTGUARD_DB_USER`, and `TRUSTGUARD_DB_PASSWORD` in Apache's environment; or
   - Edit the local-only values in `config.php`. Never commit production credentials.
6. Open `http://localhost/trustguard/` (do not open `index.html` as a `file://` URL). The frontend calls `api.php` and needs PHP and MySQL running.
7. Open `http://localhost/trustguard/api.php?action=health` and confirm the database connection check succeeds. Then choose **Create an account**. Use a valid email and a password of at least 12 characters. Account passwords are hashed using PHP's `password_hash`; the browser does not store them.
8. Sign in. Submit deployment requests, search/filter/sort them, export them as CSV, or remove individual requests. Requests are saved in MySQL and scoped to the signed-in user. Another account cannot view or delete them.
9. Use **Sign out** to invalidate the current server session.

You can also start PHP's development server from this directory with `php -S localhost:8080` after starting MySQL, then open `http://localhost:8080`. This is for local development only, not production hosting.

### Troubleshooting

- **“Can’t connect to TrustGuard”**: use the `http://localhost/...` URL, start Apache and MySQL, and check that `api.php` is reachable.
- **Database error**: import `database.sql`, verify the connection values in `config.php`, and ensure PHP's `pdo_mysql` extension is enabled.
- **Name validation error**: TrustGuard uses `mbstring` when available and falls back to UTF-8 character counting, but enabling `mbstring` is still recommended.
- **Request/CSRF error**: reload the page to obtain a fresh session token, then sign in again.
- Detailed server errors are written to the PHP/Apache error log. The API returns a generic message rather than database details.

## Application behavior and security

- The PHP API uses PDO prepared statements, MySQL foreign keys, password hashing, server-side sessions, session-ID rotation at sign-in, HTTP-only/SameSite cookies, and CSRF tokens for state-changing requests.
- Browser local storage is only used for the theme, sidebar preference, and explicitly labeled sample findings. It is not used to store passwords or deployment requests.
- `.htaccess` blocks direct web access to `config.php` and `database.sql` when Apache honors directory rules.
- Registration is open; there is no email verification, password reset, MFA, role/approval workflow, login throttling, or audit log. Add these controls before exposing the service to the public internet.
- Use HTTPS, a dedicated database user with only required privileges, a strong unique database password, regular backups, and a maintained PHP/MySQL runtime for any shared or production deployment. The XAMPP default database account is for local development only.
- The Security page displays made-up sample findings only. No AWS scan or security tool is queried.

## AWS hosting — step by step

The app can be hosted on AWS, but it does not yet have AWS SDK calls or an AWS deployment-request worker. This guide deploys the PHP website to **AWS Elastic Beanstalk** and stores persistent data in **Amazon RDS for MySQL**. Keep the database private; never make RDS publicly accessible just to simplify the setup.

### 1. Prepare AWS access

1. Choose an AWS region and create an Elastic Beanstalk PHP application and environment using the current supported PHP platform branch.
2. Create an S3 bucket for Elastic Beanstalk source bundles in that region. Block public access and enable encryption.
3. Create a private Amazon RDS for MySQL instance. Set a strong administrator credential and keep **Public access** disabled.
4. Configure the RDS security group to accept MySQL (TCP 3306) only from the Elastic Beanstalk environment's instance security group. Confirm both are in a network path that can communicate.
5. Create a least-privilege IAM role for the Elastic Beanstalk EC2 instances and a separate deployment role for CI. Do not use root credentials or long-lived IAM user keys in source files.

### 2. Create the database schema

1. Temporarily connect to the RDS instance from an approved private network path (for example, a VPN-connected workstation or a temporary bastion).
2. Create an application database and a dedicated application user. Grant that user only the privileges required by the app (`SELECT`, `INSERT`, `UPDATE`, and `DELETE` on the TrustGuard tables).
3. Run the table definitions in `database.sql` against the application database. If importing the whole file, remove or adjust its `CREATE DATABASE`/`USE` statements to match your chosen database name and managed database permissions.
4. Close the temporary database access path when the schema is ready.

### 3. Configure the Elastic Beanstalk application

1. In the Elastic Beanstalk environment configuration, set these application environment properties:
   - `TRUSTGUARD_DB_HOST`: the RDS endpoint hostname (not a URL)
   - `TRUSTGUARD_DB_PORT`: usually `3306`
   - `TRUSTGUARD_DB_NAME`: the application database name
   - `TRUSTGUARD_DB_USER`: the dedicated application database user
   - `TRUSTGUARD_DB_PASSWORD`: its password
2. Prefer storing the password in AWS Secrets Manager and configuring the environment to retrieve it using the instance role. Do not place it in GitHub variables, the repository, a Docker image, or a committed `config.php`.
3. Ensure the Elastic Beanstalk instance security group can reach RDS on port 3306, and that the RDS security-group ingress references that instance security group.
4. Enable HTTPS with a managed certificate (typically through an AWS load balancer and AWS Certificate Manager), and redirect HTTP to HTTPS before inviting users.
5. Deploy the app once, open its HTTPS URL, and create an initial account. Keep registration public only if that matches the intended access policy.

### 4. Optional: use AWS for real deployments

The TrustGuard **Request a deployment** button currently only writes a database row. To make it start an actual AWS deployment, build a separate authenticated backend worker that:

1. Claims an approved request from a queue/table and records a state such as pending, approved, running, succeeded, or failed.
2. Assumes a narrowly scoped IAM role (or uses an instance/task role) rather than accepting AWS keys from the browser.
3. Validates the service, artifact, environment, and authorization server-side before calling the chosen AWS deployment service.
4. Uses an approval gate for production, an idempotency key, retries with limits, and an audit trail.
5. Persists the real execution status and exposes it through an authenticated API.

Use IAM roles, Secrets Manager, CloudWatch logs/alarms, and CloudTrail. Never send AWS access keys to JavaScript or accept unrestricted AWS commands from a user form. The worker, approvals, AWS calls, status API, and scanner integration are **not included** in this project.

## CI/CD — GitHub Actions to Elastic Beanstalk

This example is a separate hosting pipeline. It uploads the repository to an Elastic Beanstalk environment after a push to `main`; it does not run when an in-app request is submitted. It assumes that the AWS resources in the preceding section have already been created.

### 1. Establish GitHub-to-AWS identity

1. Configure the AWS IAM OIDC identity provider for `token.actions.githubusercontent.com` if your account does not already have it.
2. Create an IAM role trusted only by your GitHub organization/repository and the `main` branch (or a protected GitHub environment). Grant it only the required permissions: upload an object to the designated source-bundle S3 bucket, create an Elastic Beanstalk application version, update the selected environment, and describe/wait for that environment.
3. Do not store an AWS access key as a GitHub secret. The workflow below exchanges the GitHub OIDC token for short-lived AWS credentials.
4. In GitHub repository **Settings → Secrets and variables → Actions → Variables**, add:
   - `AWS_REGION`
   - `AWS_ROLE_ARN` (the GitHub OIDC deployment role ARN)
   - `EB_APPLICATION_NAME`
   - `EB_ENVIRONMENT_NAME`
   - `EB_SOURCE_BUCKET` (the private source-bundle bucket)
5. Protect `main` with pull-request review and required checks. Restrict production deployments using GitHub Environments and required reviewers.

### 2. Add a workflow

Create `.github/workflows/deploy.yml` with the following example. Update `main` and use the exact application, environment, bucket, role, and region created in AWS.

```yaml
name: Deploy TrustGuard to Elastic Beanstalk

on:
  push:
    branches: [main]
  workflow_dispatch:

permissions:
  contents: read
  id-token: write

jobs:
  deploy:
    runs-on: ubuntu-latest
    environment: production
    steps:
      - name: Check out source
        uses: actions/checkout@v4

      - name: Configure short-lived AWS credentials
        uses: aws-actions/configure-aws-credentials@v4
        with:
          role-to-assume: ${{ vars.AWS_ROLE_ARN }}
          aws-region: ${{ vars.AWS_REGION }}

      - name: Package application
        run: |
          zip -r trustguard.zip . \
            -x ".git/*" \
               ".github/*" \
               "README.md" \
               "database.sql"

      - name: Upload source bundle
        env:
          BUCKET: ${{ vars.EB_SOURCE_BUCKET }}
          VERSION: ${{ github.sha }}
        run: aws s3 cp trustguard.zip "s3://${BUCKET}/trustguard/${VERSION}.zip"

      - name: Create application version
        env:
          BUCKET: ${{ vars.EB_SOURCE_BUCKET }}
          APP: ${{ vars.EB_APPLICATION_NAME }}
          VERSION: ${{ github.sha }}
        run: |
          aws elasticbeanstalk create-application-version \
            --application-name "$APP" \
            --version-label "$VERSION" \
            --source-bundle S3Bucket="$BUCKET",S3Key="trustguard/${VERSION}.zip" \
            --process

      - name: Deploy and wait
        env:
          APP: ${{ vars.EB_APPLICATION_NAME }}
          ENVIRONMENT: ${{ vars.EB_ENVIRONMENT_NAME }}
          VERSION: ${{ github.sha }}
        run: |
          aws elasticbeanstalk update-environment \
            --application-name "$APP" \
            --environment-name "$ENVIRONMENT" \
            --version-label "$VERSION"
          aws elasticbeanstalk wait environment-updated \
            --application-name "$APP" \
            --environment-names "$ENVIRONMENT"
```

### 3. Run and verify the pipeline

1. Commit the workflow to a feature branch and open a pull request. Add lint/tests and a review gate before allowing deployment to `main`.
2. Merge to `main` or use **Actions → Deploy TrustGuard to Elastic Beanstalk → Run workflow**.
3. Review the job logs. A successful upload is not sufficient: verify Elastic Beanstalk health and open the HTTPS app URL.
4. Check CloudWatch/Elastic Beanstalk logs after deployment. Roll back by redeploying a previously healthy application version.
5. Add database backups, schema migration review, dependency scanning, and staging deployment before production use.

The workflow is a starting point, not a complete production release system: it has no test suite or application health-check gate yet. Pin third-party actions to reviewed full commit SHAs for hardened production use, and tailor the IAM permissions to the exact resources.

### Jenkins alternative

If your team uses Jenkins instead of GitHub Actions:

1. Install/enable Pipeline and AWS integration support on a maintained Jenkins controller.
2. Create a pipeline job connected to this repository and configure a webhook or multibranch scan.
3. Prefer short-lived AWS credentials from an agent role or federation. Store any unavoidable credentials in Jenkins Credentials, not in a `Jenkinsfile`.
4. Add stages for checkout, PHP syntax checks, tests, packaging, Elastic Beanstalk upload/deploy, and health verification. Require manual approval before production.
5. Restrict agent IAM permissions and network access. Keep the controller private, patched, backed up, and protected with MFA/SSO.

Jenkins is not connected to TrustGuard, and no Jenkinsfile or Jenkins credentials are included.

## Files

- `index.html`, `styles.css`, `app.js` — accessible responsive browser interface and API client
- `api.php` — JSON API, account/session handling, and per-user request operations
- `config.php` — database connection defaults and environment-variable configuration
- `database.sql` — initial database and table schema
- `.htaccess` — Apache rule to deny direct access to configuration and SQL files
