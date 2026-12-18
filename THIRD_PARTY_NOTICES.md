# 随附的第三方代码

反馈页按需加载 [libheif-js 1.23.7](https://www.npmjs.com/package/libheif-js/v/1.23.7) 的独立 WebAssembly 解码器，使用 LGPL v3。原始发行文件与许可全文随 `/feedback-heic.js` 提供。对应[打包源码与构建脚本](https://github.com/catdad-experiments/libheif-js)、[libheif](https://github.com/strukturag/libheif) 和 [libde265](https://github.com/strukturag/libde265) 可独立获取。替换本地 `libheif-js/libheif-wasm/libheif-bundle.js` 后运行 `npm run build` 即可重建工作线程。

`samples/` 中的可选发布快照打包了 Zod。以下许可适用于其中的 Zod 代码。

MIT License

Copyright (c) 2025 Colin McDonnell

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
