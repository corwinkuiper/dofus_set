prepare-web:
    (cd wasm; wasm-pack build --release --target web)
    rm -rf web/src/lib/pkg
    cp -r wasm/pkg web/src/lib/pkg

web: prepare-web
    (cd web; npm install --no-save --prefer-offline --no-audit; npm run dev)

# Downloads current item data from dofusdu.de into data/, for the native
# benchmark and tests. The website fetches it itself at runtime.
fetch-data:
    mkdir -p data
    curl -sfS --compressed -o data/version.json https://api.dofusdu.de/dofus3/v1/meta/version
    curl -sfS --compressed -o data/equipment_en.json https://api.dofusdu.de/dofus3/v1/en/items/equipment/all
    curl -sfS --compressed -o data/equipment_fr.json https://api.dofusdu.de/dofus3/v1/fr/items/equipment/all
    curl -sfS --compressed -o data/sets_en.json https://api.dofusdu.de/dofus3/v1/en/sets/all
    curl -sfS --compressed -o data/sets_fr.json https://api.dofusdu.de/dofus3/v1/fr/sets/all

# Needs `just fetch-data` first.
bench:
    cargo run --release -p bench
