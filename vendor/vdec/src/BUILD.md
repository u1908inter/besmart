# How vdec.wasm was built

- FFmpeg 6.1.2, https://github.com/FFmpeg/FFmpeg/tree/n6.1.2 (LGPL 2.1 or later; no GPL or non-free parts), decoders only
- Compiler: Zig 0.17.1 (`zig cc -target wasm32-wasi`) as cc, `zig ar`, `zig ranlib`
- After configure: in config.h set HAVE_MMAP to 0 and add `#define tempnam(a,b) NULL`; in ffbuild/config.mak replace -Oz with -O2

```sh
./configure --cc=zcc --ar=zar --ranlib=zranlib --nm="nm" --enable-cross-compile --target-os=none --arch=wasm32 --disable-asm --disable-inline-asm --disable-x86asm --disable-everything --disable-programs --disable-doc --disable-network --disable-pthreads --disable-os2threads --disable-w32threads --disable-autodetect --disable-debug --disable-stripping --disable-runtime-cpudetect --disable-avdevice --disable-avfilter --disable-swresample --disable-swscale --disable-postproc --disable-iconv --enable-small --enable-decoder=mpeg1video,mpeg2video,mpeg4,msmpeg4v1,msmpeg4v2,msmpeg4v3,wmv1,wmv2,wmv3,vc1,h263,mjpeg,cinepak,flv,indeo5,indeo4,indeo3,msvideo1,msrle,rawvideo,huffyuv --enable-demuxer=mpegps,mpegvideo,mpegts,asf,avi,m4v,flv --enable-parser=mpegvideo,mpeg4video,vc1,h263 --extra-cflags="-O2 -D_WASI_EMULATED_SIGNAL -D_WASI_EMULATED_PROCESS_CLOCKS"
make libavformat/libavformat.a libavcodec/libavcodec.a libavutil/libavutil.a
zig cc -target wasm32-wasi -O2 -mexec-model=reactor -I. vdec.c libavformat/libavformat.a libavcodec/libavcodec.a libavutil/libavutil.a \
  -lwasi-emulated-signal -lwasi-emulated-process-clocks -Wl,--gc-sections -s -o vdec.wasm
```
