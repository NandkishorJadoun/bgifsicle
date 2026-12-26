# Real GIF Fixtures

Drop real `.gif` files into this directory to run differential tests against `gifsicle 1.96`:

```sh
./tests/diff_test.sh
```

Good coverage includes:
- single-frame and multi-frame animations
- GIF87a and GIF89a files
- interlaced images
- transparency and disposal methods
- global and local color tables
- comments and NETSCAPE2.0 loop counts
