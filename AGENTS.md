Each folder here is a Blood package (`package.blood` + `.blood` files): `objstore` is the core, and `s3`, `gcs`, `azure` and `r2` depend on it. There is no workspace, because Blood can't hold both a local and a fetched `objstore`.

Run `blood guide` for syntax/laws, `blood guide std` for typed stdlib signatures, and `blood guide list` for all topics.
Run `blood check` and `blood test` in the package's folder after edits (both auto-sync disk). `r2` also has `cd testdata && npm ci && npm test`.

The stores fetch `objstore` by Git tag, so they don't see an edit to it until you commit, tag and relock.

To release, use one tag for all five packages:

1. Set the new version and tag in every `package.blood`, including the tag in `r2/testdata/worker`, and in the READMEs. Commit.
2. Tag that commit, then push it and the tag.
3. Run `blood pkg lock` in each store, run the tests, then commit the locks and push.

The locks come after the tag because Blood can only lock a tag it can fetch. Apps use their own lock, so old ones at the tag do no harm. Never move a pushed tag.
