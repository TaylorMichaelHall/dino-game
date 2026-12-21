import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

// Stand in for DynamoDB with a list of rows
interface Row {
	gameId: { S: string };
	playerId: { S: string };
	[key: string]: unknown;
}
const rows: Row[] = [];
Object.assign(globalThis, { rows });
const fake = `
	export class QueryCommand { constructor(i) { this.query = i } }
	export class UpdateItemCommand { constructor(i) { this.update = i } }
	export class DynamoDBClient {
		async send({ query, update }) {
			if (query) return { Items: rows.filter((r) => r.gameId.S === query.ExpressionAttributeValues[":g"].S) };
			const { Key, ExpressionAttributeValues: v } = update;
			let row = rows.find((r) => r.gameId.S === Key.gameId.S && r.playerId.S === Key.playerId.S);
			if (!row) rows.push(row = { ...Key });
			row.plays = { N: String(Number(row.plays?.N ?? 0) + 1) };
			if (v[":score"]) Object.assign(row, { score: v[":score"], initials: v[":initials"], date: v[":date"], dino: v[":dino"] });
		}
	}`;
registerHooks({
	resolve: (name, context, next) =>
		name === "@aws-sdk/client-dynamodb"
			? { url: `data:text/javascript,${encodeURIComponent(fake)}`, shortCircuit: true }
			: next(name, context),
});
const path = "../lambda/leaderboard.mjs";
const { handler } = await import(path);

const get = async (game?: string) => {
	const res = await handler({
		requestContext: { http: { method: "GET" } },
		...(game && { queryStringParameters: { game } }),
	});
	return { status: res.statusCode, ...JSON.parse(res.body) };
};
const post = async (body: object) => {
	const res = await handler({
		requestContext: { http: { method: "POST" } },
		body: JSON.stringify(body),
	});
	return { status: res.statusCode, ...JSON.parse(res.body) };
};
const scores = (r: { entries: { score: number }[] }) =>
	r.entries.map((e) => e.score);

test("the two versions keep separate leaderboards", async () => {
	const player = { playerId: "same-person", initials: "IAN", dino: "trex" };
	// The classic never sends a game, and must keep landing on the old board
	assert.deepEqual(scores(await post({ ...player, score: 900 })), [900]);
	assert.deepEqual(
		scores(await post({ ...player, score: 300, game: "jurassic_escape_3d" })),
		[300],
	);
	assert.deepEqual(scores(await get()), [900]);
	assert.deepEqual(scores(await get("jurassic_escape_3d")), [300]);
	assert.deepEqual([...new Set(rows.map((r) => r.gameId.S))], [
		"jurassic_escape",
		"jurassic_escape_3d",
	]);
});

test("made-up games are turned away", async () => {
	assert.equal((await get("tetris")).status, 400);
	assert.equal((await post({ playerId: "x", game: "tetris" })).status, 400);
	assert.equal(rows.length, 2);
});
