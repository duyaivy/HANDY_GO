$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)

# Test-only credentials for the throwaway container (see docker-compose.payment-test.yml).
$testUrl = 'postgresql://handygo_test:handygo_test_pw@localhost:55433/handygo_hg51_payment_test'
$env:PAYMENT_TEST_DATABASE_URL = $testUrl
$env:DATABASE_URL_PAYMENT = $testUrl
$env:DIRECT_URL_PAYMENT = $testUrl
$env:DATABASE_URL_WALLET = 'postgresql://wallet_test:handygo_test_pw@localhost:55434/handygo_hg51_wallet_test'
$env:DIRECT_URL_WALLET = $env:DATABASE_URL_WALLET
$env:DATABASE_URL_ORDER = 'postgresql://order_test:handygo_test_pw@localhost:55435/handygo_hg51_order_test'
$env:DIRECT_URL_ORDER = $env:DATABASE_URL_ORDER
$env:RABBITMQ_URL = 'amqp://handygo_test:handygo_test_pw@localhost:56674'
$env:RABBITMQ_EXCHANGE = 'handygo-payment-test.events'
$env:TOPUP_MOCK_ENABLED = 'true'
$env:NODE_ENV = 'test'
