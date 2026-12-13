# Deployment Documentation

How to deploy, configure and operate OpenCRQ is documented on
[the Filigran documentation site](https://filigran.io/docs/opencrq/). This folder keeps the pages
that describe what OpenCRQ does after the latest release the site documents, until the site
publishes it.

## Index

- [**Architecture**](architecture.md)  
  Technical overview of the architecture.

- [**Configuration**](configuration.md)  
  Reference for environment variables and configuration settings.

- [**HTTPS and private certificate authorities**](https-and-certificates.md)  
  Why HTTPS is required beyond localhost, how to make the backend trust a private CA, and a lab recipe with one CA for the whole platform.

- [**Metrics**](metrics.md)  
  Contract for every metric OpenCRQ exposes, plus a scrape recipe and OpenCTI-compatible recording rules.

- [**OpenCTI Connector**](opencti-connector.md)  
  Live Stream filter, token access requirements and tenant connection steps for the OpenCTI connector.

- [**Observations endpoint**](observations-endpoint.md)  
  How an external connector posts observation messages: the message, the answers, the bounds and the token.

- [**OpenAEV Connector**](openaev-connector.md)  
  What the OpenAEV connector syncs, what the OpenAEV side must provide, how often each phase runs and when what it reported goes stale.

- [**Anonymous Usage Telemetry**](usage-telemetry.md)  
  What anonymous usage statistics are collected and how to tag deployments.
