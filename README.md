
### Standalone Manager deployment

After reviewing the Manager release and its source, copy the matching release
asset manager-web.json to build/manager-web.json in a reviewed portal PR.
Pages downloads the named ZIP, verifies its pinned SHA-256 and file manifest
and stages /shinkiemu/manager/<commit>/. Revert the pin to roll back.
Without a pin no standalone build is deployed. This path carries no core
catalog. Keep /shinkiemu/play/ on its existing pair until a separate feed
passes ABI and browser acceptance. Never copy the experimental catalog here.
