# How The Shape Factory is put together

Everything is plain JavaScript modules: Three.js draws, Planck (Box2D) does physics, Vite builds one HTML file.

- `src/core/` has no drawing or DOM code and runs in Node. Physics is a flat side-on plane (x right, y up, 1 unit = one cube).
- `src/view/` turns core state into 3D. The plane sits at z = 0; pieces are centred on it and about 1 unit deep. The camera is in front, at +z, looking slightly down.
- `src/ui/`, `src/input.js`, `src/audio.js`, `src/main.js` are menus, controls, sound and the loop.

## Core objects the view reads

- **piece** `{ id, mould, variant, polys, ops, rev, mass }`, in its group's local frame. `mould` is cube, ball, drum, wedge, cone or ring. `variant === 'end'` is a drum lying down, end-on (axis along z). `ops` replays what was done to the fresh mould: `{ m:[a,b,c,d,e,f], z }` maps x' = a x + b y + e, y' = c x + d y + f, z' = z·z₀ (thickness factor); `{ cut:[nx,ny,d] }` keeps nx·x + ny·y <= d; `{ keep: polys }` keeps only the part inside those polygons. `rev` changes whenever the geometry does.
- **group** `{ id, x, y, a, pieces }`: position and angle (radians).
- **lane** (`src/core/lane.js`) `{ site, groups, actors, events, result, data, t, live }`.
- **actor** `{ kind, x, y, a, ...}`: anything in a lane that is not a piece.
- **site** comes from `order.site()` in `src/core/orders.js`: `solids` (convex polygons), `zone`, plus markers such as `bell`, `hole`, `line`, `target`, `water`, `drop`, `cloud`, `notches`, `tol`, `tall`, `fan`, `pinsAt`.

## View module contracts

- `pieces.js`: `pieceGeometry(piece) -> BufferGeometry` in the group's frame (positions, normals), silhouettes matching `polys`; `toyMaterial(hex, opts)` shared cached glossy plastic.
- `workers.js`: `createWorker(playerIndex) -> { object, setMood(m), setPose(p), lookAt(x, y), update(dt, t) }`. Feet at the origin, about 2 units tall, facing +z. Moods: focus, happy, sad, worried, wow. Poses: idle, work, cheer, slump, lever, shiver.
- `factory.js`: `createRoom()`, `createMachine()`, `createConveyor(width)`, `createBench(hex, width, depth)`, `createPress(mould, hex)`, `createPodium(hex, height)`. Each returns `{ object, update(dt, t), ... }`.
- `scenery.js`: `createScenery(order, site, playerIndex) -> { object, update(dt, t, lane|null) }` and `createActor(actor, order, playerIndex) -> { object, update(actor, dt, lane) }`.
- `src/audio.js`: `createAudio() -> { unlock(), play(name, opts), music(name|null), setMuted(b), muted }`.
