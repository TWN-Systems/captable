set -eu
cd "$(dirname "$0")"
cargo build --locked --release --target wasm32-unknown-unknown
wasm-bindgen --target web --out-dir build target/wasm32-unknown-unknown/release/captable_edge.wasm
node gui/build.mjs
node_modules/.bin/esbuild worker.mjs --bundle --alias:zod=./gui/node_modules/zod --minify --loader:.txt=text --format=esm --external:*.wasm --external:cloudflare:workers --outfile=build/worker.mjs
sed -i.bak 's|\./build/captable_edge_bg.wasm|./captable_edge_bg.wasm|g' build/worker.mjs
rm build/worker.mjs.bak
