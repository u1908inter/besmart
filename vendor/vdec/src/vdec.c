/* BeSmart video helper: decodes old BGA movies (mpg, wmv, avi) from memory to RGBA. Uses FFmpeg (LGPL 2.1+). */
#include <stdlib.h>
#include <string.h>
#include "libavformat/avformat.h"
#include "libavcodec/avcodec.h"
#include "libavutil/pixdesc.h"
#include "libavutil/log.h"
#define X(n) __attribute__((export_name(#n)))
typedef struct { uint8_t *d; int64_t n, p; AVFormatContext *f; AVCodecContext *c; AVIOContext *io; AVFrame *fr; AVPacket *pk; int s, eof, w, h; double tb, t0, last, step, want; uint8_t *rgba; } V;
X(vmalloc) void *vmalloc(int n) { return malloc(n); }
X(vfree) void vfree(void *p) { free(p); }
static int rd(void *o, uint8_t *b, int n) { V *v = o; int64_t r = v->n - v->p; if (r <= 0) return AVERROR_EOF; if (n > r) n = r; memcpy(b, v->d + v->p, n); v->p += n; return n; }
static int64_t sk(void *o, int64_t q, int w) { V *v = o; if (w & AVSEEK_SIZE) return v->n; w &= 3; if (w == 1) q += v->p; else if (w == 2) q += v->n; if (q < 0) return -1; return v->p = q > v->n ? v->n : q; }
X(vclose) void vclose(V *v) { if (!v) return; avcodec_free_context(&v->c); if (v->f) avformat_close_input(&v->f); if (v->io) { av_freep(&v->io->buffer); avio_context_free(&v->io); } av_frame_free(&v->fr); av_packet_free(&v->pk); free(v->rgba); free(v->d); free(v); }
/* takes ownership of d */
X(vopen) V *vopen(uint8_t *d, int n) {
  av_log_set_level(AV_LOG_QUIET);
  V *v = calloc(1, sizeof *v); v->d = d; v->n = n; v->f = avformat_alloc_context();
  v->io = avio_alloc_context(av_malloc(32768), 32768, 0, v, rd, NULL, sk); v->f->pb = v->io; v->f->flags |= AVFMT_FLAG_CUSTOM_IO; v->f->probesize = 3000000;
  if (avformat_open_input(&v->f, "", NULL, NULL) < 0) { vclose(v); return NULL; }
  avformat_find_stream_info(v->f, NULL);
  const AVCodec *k = NULL; v->s = av_find_best_stream(v->f, AVMEDIA_TYPE_VIDEO, -1, -1, &k, 0);
  if (v->s < 0 || !k) { vclose(v); return NULL; }
  AVStream *st = v->f->streams[v->s]; for (unsigned i = 0; i < v->f->nb_streams; i++) if ((int)i != v->s) v->f->streams[i]->discard = AVDISCARD_ALL;
  v->c = avcodec_alloc_context3(k); avcodec_parameters_to_context(v->c, st->codecpar); v->c->flags2 |= AV_CODEC_FLAG2_FAST;
  if (avcodec_open2(v->c, k, NULL) < 0) { vclose(v); return NULL; }
  v->fr = av_frame_alloc(); v->pk = av_packet_alloc(); v->tb = av_q2d(st->time_base);
  AVRational r = st->avg_frame_rate.num ? st->avg_frame_rate : st->r_frame_rate; v->step = r.num && r.den ? (double)r.den / r.num : 1 / 30.; if (v->step < .005 || v->step > 1) v->step = 1 / 30.;
  v->t0 = -1; v->last = -v->step; v->w = v->c->width; v->h = v->c->height; return v;
}
static inline uint8_t cl(int x) { return x < 0 ? 0 : x > 255 ? 255 : x; }
static int conv(V *v) {
  AVFrame *f = v->fr; int w = f->width, h = f->height; const AVPixFmtDescriptor *p = av_pix_fmt_desc_get(f->format); if (!p || w <= 0 || h <= 0 || w > 4096 || h > 4096) return 0;
  if (!v->rgba || w != v->w || h != v->h) { free(v->rgba); v->rgba = malloc((size_t)w * h * 4); v->w = w; v->h = h; } if (!v->rgba) return 0;
  uint8_t *o = v->rgba; int rgb = p->flags & AV_PIX_FMT_FLAG_RGB, planar = p->flags & AV_PIX_FMT_FLAG_PLANAR;
  if (!rgb && planar && p->nb_components >= 3 && p->comp[0].depth == 8) {
    int cx = p->log2_chroma_w, cy = p->log2_chroma_h, full = f->color_range == AVCOL_RANGE_JPEG || strstr(p->name, "yuvj") != NULL;
    int ky = full ? 65536 : 76309, off = full ? 0 : 16, rv = full ? 91881 : 104597, gu = full ? 22554 : 25675, gv = full ? 46802 : 53279, bu = full ? 116130 : 132201;
    for (int y = 0; y < h; y++) { const uint8_t *Y = f->data[0] + (ptrdiff_t)y * f->linesize[0], *U = f->data[1] + (ptrdiff_t)(y >> cy) * f->linesize[1], *Q = f->data[2] + (ptrdiff_t)(y >> cy) * f->linesize[2];
      for (int x = 0; x < w; x++, o += 4) { int l = (Y[x] - off) * ky + 32768, u = U[x >> cx] - 128, q = Q[x >> cx] - 128; o[0] = cl((l + rv * q) >> 16); o[1] = cl((l - gu * u - gv * q) >> 16); o[2] = cl((l + bu * u) >> 16); o[3] = 255; } }
    return 1;
  }
  if (p->flags & AV_PIX_FMT_FLAG_PAL) { const uint32_t *pal = (const uint32_t *)f->data[1]; for (int y = 0; y < h; y++) { const uint8_t *s = f->data[0] + (ptrdiff_t)y * f->linesize[0]; for (int x = 0; x < w; x++, o += 4) { uint32_t c = pal[s[x]]; o[0] = c >> 16; o[1] = c >> 8; o[2] = c; o[3] = 255; } } return 1; }
  if (p->nb_components < 1) return 0;
  uint16_t *line = malloc(w * 2 + 16); if (!line) return 0;
  for (int k = 0; k < 3; k++) { int c = p->nb_components >= 3 ? k : 0, dp = p->comp[c].depth, cx = !rgb && c ? p->log2_chroma_w : 0, cy = !rgb && c ? p->log2_chroma_h : 0;
    for (int y = 0; y < h; y++) { av_read_image_line(line, (const uint8_t **)f->data, f->linesize, p, 0, y >> cy, c, (w + (1 << cx) - 1) >> cx, 0); uint8_t *q = o + (size_t)y * w * 4 + k; for (int x = 0; x < w; x++) { int s = line[x >> cx]; q[x * 4] = dp >= 8 ? s >> (dp - 8) : s * 255 / ((1 << dp) - 1); } } }
  free(line);
  for (size_t i = 0; i < (size_t)w * h; i++) { uint8_t *q = o + i * 4; if (!rgb && p->nb_components >= 3) { int l = (q[0] - 16) * 76309 + 32768, u = q[1] - 128, r = q[2] - 128; q[0] = cl((l + 104597 * r) >> 16); q[1] = cl((l - 25675 * u - 53279 * r) >> 16); q[2] = cl((l + 132201 * u) >> 16); } q[3] = 255; }
  return 1;
}
/* next frame: time in seconds from the start of the movie, or -1 at the end. Frames before skip are decoded but not converted. */
X(vnext) double vnext(V *v, double skip) {
  for (;;) {
    int r = avcodec_receive_frame(v->c, v->fr);
    if (r >= 0) {
      double t = v->fr->best_effort_timestamp != AV_NOPTS_VALUE ? v->fr->best_effort_timestamp * v->tb : (v->last < -1e8 ? v->want : v->last + v->step) + (v->t0 > 0 ? v->t0 : 0); if (v->t0 < 0) v->t0 = t; t -= v->t0; if (t < v->last) t = v->last + v->step; v->last = t;
      if (t + v->step < skip) continue; if (conv(v)) return t; continue;
    }
    if (r == AVERROR_EOF) return -1; if (r != AVERROR(EAGAIN)) return -1;
    if (v->eof) return -1;
    for (;;) { r = av_read_frame(v->f, v->pk); if (r < 0) { v->eof = 1; avcodec_send_packet(v->c, NULL); break; } if (v->pk->stream_index == v->s) { avcodec_send_packet(v->c, v->pk); av_packet_unref(v->pk); break; } av_packet_unref(v->pk); }
  }
}
X(vseek) void vseek(V *v, double t) { /* go to a key frame at or before t; falls back to the start */
  int64_t ts = (int64_t)((t + (v->t0 > 0 ? v->t0 : 0)) / v->tb); if (t <= 0 || av_seek_frame(v->f, v->s, ts, AVSEEK_FLAG_BACKWARD) < 0) av_seek_frame(v->f, v->s, 0, AVSEEK_FLAG_BACKWARD | AVSEEK_FLAG_BYTE) ;
  avcodec_flush_buffers(v->c); v->eof = 0; v->last = -1e9; v->want = t;
}
X(vrgba) uint8_t *vrgba(V *v) { return v->rgba; }
X(vw) int vw(V *v) { return v->w; }
X(vh) int vh(V *v) { return v->h; }
X(vdur) double vdur(V *v) { return v->f->duration > 0 ? v->f->duration / 1e6 : 0; }
