# Ballerina model

The active asset is `public/models/ballerina.glb`. It replaces the stylized Michelle character.

## Sources

- **Human mesh, anatomical rig, and eyes:** [Female base mesh - 3D Person, Rigged A-pose](https://www.innerscene.com/tools/library/3d-parts/female-base-mesh-3d-person-rigged-a-pose-dba97ed5), Innerscene, adapted from MakeHuman assets. The source page dedicates the asset to **CC0**, allowing modification and redistribution. Downloaded 2026-10-19.
  - Saved source: `assets/source/female-base.glb`
  - SHA-256: `a571a5872a5f9d75c013ce6d88b3484436cf2109bf133fbc31e42c41f52389f1`
- **Skin color texture:** MakeHuman's `young_caucasian_female/young_lightskinned_female_diffuse.png`, from the [MakeHuman system assets CC0 pack](https://static.makehumancommunity.org/assets/assetpacks/makehuman_system_assets.html). The pack lists this skin as **CC0**.
  - Pack: https://files.makehumancommunity.org/asset_packs/makehuman_system_assets/makehuman_system_assets_cc0.zip
  - Saved texture: `assets/source/young_lightskinned_female_diffuse.png`
  - SHA-256: `b2a6ac8cd4f9febdb447368e29c76cd68410bb66e46d9dcfa2d5f75126eea8fc`

[CC0 1.0 dedication](https://creativecommons.org/publicdomain/zero/1.0/). These sources are anatomically modeled human assets, not a scan or likeness of a particular performer.

## Adaptation

`scripts/prepare-ballerina.py` calibrates the anatomical rig to a T-pose, aligns its pelvis landmark, adds retargeting endpoints, and maps the main joints to the existing humanoid names. It authors a fitted rose leotard, pale ballet tights and slippers, close-fitting swept hair and a small bun, and three folded tulle skirt layers. Skin texture colors are sampled onto the detailed mesh as vertex colors. Internal mouth/socket faces are omitted so transparent dots do not reveal colored internal anatomy through the face. The costume and accessories are joined into the body's single skinned mesh, so the same particle dynamics apply to all visible surfaces. The skirt follows the pelvis; it does not have a separate cloth solver.

The editable completed character is `assets/ballerina.blend`. Only the clothed exported character is in `public/`; source assets are outside the served asset directory.

## Rebuild

Run in `demo-1` using Blender 5.2 or later:

```sh
/path/to/Blender --background --factory-startup --python scripts/prepare-ballerina.py
node scripts/prepare-aist.mjs
npm run prepare:mocap
```

The AIST converter needs its existing local source cache (`npm run prepare:aist` downloads it if missing). Both converters regenerate motion for this model's bind pose and proportions.
