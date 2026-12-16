# clipvec provenance

The runtime modules and empty vector template come from [clipvec](https://github.com/nekomimianko/clipvec) at commit `29130f54311b35f7d8bd4c1d1d357a5a9253f1cd`. The included files retain the upstream MIT license. The format adapter and stroke extraction are implemented in `scripts/`.

In v1.1.0 the local copy of `container.py` uses SQLite serialization when available to avoid file locks in a shared temporary directory. The file fallback removes the temporary database after each commit.
