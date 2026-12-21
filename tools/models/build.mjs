/** Sculpts every creature and writes public/models/<name>.glb. */
import { execFile } from "node:child_process";
import { writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Document, Logger, NodeIO } from "@gltf-transform/core";
import {
	EXTMeshoptCompression,
	KHRMeshQuantization,
} from "@gltf-transform/extensions";
import { quantize, reorder } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer";
import * as creatures from "./creatures.mjs";

const out = join(dirname(fileURLToPath(import.meta.url)), "../../public/models");
await Promise.all([
	MeshoptEncoder.ready,
	MeshoptDecoder.ready,
	MeshoptSimplifier.ready,
]);
const io = new NodeIO()
	.registerExtensions([EXTMeshoptCompression, KHRMeshQuantization])
	.registerDependencies({
		"meshopt.encoder": MeshoptEncoder,
		"meshopt.decoder": MeshoptDecoder,
	});

const all = Object.keys(creatures).filter((n) => n !== "mergeParts");
const wanted = process.argv.length > 2 ? process.argv.slice(2) : all;
if (wanted.length > 1) {
	// Each creature is independent, so give each its own process.
	const queue = [...wanted];
	const worker = async () => {
		for (let name = queue.shift(); name; name = queue.shift())
			await new Promise((done, fail) =>
				execFile(
					process.execPath,
					[fileURLToPath(import.meta.url), name],
					(error, stdout) => {
						if (error) return fail(error);
						process.stdout.write(stdout);
						done();
					},
				),
			);
	};
	const lanes = Math.max(1, Math.min(6, availableParallelism() - 2));
	await Promise.all(Array.from({ length: lanes }, worker));
	process.exit(0);
}
for (const name of wanted) {
	const make = creatures[name];
	const start = performance.now();
	const model = make();
	const doc = new Document().setLogger(new Logger(Logger.Verbosity.ERROR));
	const buffer = doc.createBuffer();
	const scene = doc.createScene(name);
	const root = doc.createNode(name);
	scene.addChild(root);

	const index = new Map(model.bones.map((b, i) => [b.name, i]));
	const nodes = model.bones.map((b) => doc.createNode(b.name));
	const skin = doc.createSkin();
	const inverse = [];
	model.bones.forEach((b, i) => {
		const parent = b.parent && model.bones[index.get(b.parent)];
		if (b.parent && !parent) throw new Error(`${name}: no bone ${b.parent}`);
		nodes[i].setTranslation(
			parent ? b.pos.map((v, k) => v - parent.pos[k]) : b.pos,
		);
		(parent ? nodes[index.get(b.parent)] : root).addChild(nodes[i]);
		skin.addJoint(nodes[i]);
		inverse.push(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, ...b.pos.map((v) => -v), 1);
	});
	const accessor = (type, array) =>
		doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);
	skin.setInverseBindMatrices(accessor("MAT4", new Float32Array(inverse)));

	const mesh = doc.createMesh(name);
	let triangles = 0;
	for (const part of ["skin", "metal", "horn", "eyes"]) {
		if (!model[part]?.length) continue;
		const g = creatures.mergeParts(model[part]);
		const count = g.pos.length / 3;
		const joints = new Uint8Array(count * 4);
		const weights = new Float32Array(count * 4);
		g.joints.forEach((w, i) => {
			const top = Object.entries(w)
				.sort((a, b) => b[1] - a[1])
				.slice(0, 4);
			const total = top.reduce((s, e) => s + e[1], 0);
			top.forEach(([bone, v], k) => {
				if (!index.has(bone)) throw new Error(`${name}: no bone ${bone}`);
				joints[i * 4 + k] = index.get(bone);
				weights[i * 4 + k] = v / total;
			});
		});
		const col = new Uint16Array(
			g.col.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 65535)),
		);
		const prim = doc
			.createPrimitive()
			.setMaterial(doc.createMaterial(part))
			.setIndices(accessor("SCALAR", new Uint32Array(g.idx)))
			.setAttribute("POSITION", accessor("VEC3", new Float32Array(g.pos)))
			.setAttribute("NORMAL", accessor("VEC3", new Float32Array(g.nor)))
			.setAttribute("COLOR_0", accessor("VEC4", col).setNormalized(true))
			.setAttribute("JOINTS_0", accessor("VEC4", joints))
			.setAttribute("WEIGHTS_0", accessor("VEC4", weights));
		if (part === "eyes")
			prim.setAttribute("TEXCOORD_0", accessor("VEC2", new Float32Array(g.uv)));
		mesh.addPrimitive(prim);
		triangles += g.idx.length / 3;
	}
	root.addChild(doc.createNode("body").setMesh(mesh).setSkin(skin));
	await doc.transform(
		reorder({ encoder: MeshoptEncoder }),
		quantize({
			pattern: /^(POSITION|NORMAL|TEXCOORD|WEIGHTS|JOINTS)/,
			quantizePosition: 14,
			quantizeNormal: 8,
		}),
	);
	doc
		.createExtension(EXTMeshoptCompression)
		.setRequired(true)
		.setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
	const glb = await io.writeBinary(doc);
	writeFileSync(join(out, `${name}.glb`), glb);
	console.log(
		`${name.padEnd(16)} ${String(triangles).padStart(6)} tris ${(glb.length / 1024).toFixed(0).padStart(5)} KB  ${((performance.now() - start) / 1000).toFixed(1)}s`,
	);
}
