import { randomUUID } from "node:crypto";

import { assert } from "@acdh-oeaw/lib";
import { checkInstitutionalRepresentatives } from "@dariah-eric/database/integrity-service";
import * as schema from "@dariah-eric/database/schema";
import { describe, expect, it } from "vitest";

import { createPublishedDocument } from "@/lib/data/entity-lifecycle";
import type { Transaction } from "@/lib/db";
import { withTransaction } from "@/test/lib/with-transaction";

type Tx = Transaction;
type UnitType = (typeof schema.organisationalUnitTypesEnum)[number];
type RoleType = (typeof schema.personRoleTypesEnum)[number];

const past = new Date("2020-01-01T00:00:00Z");
const ended = new Date("2022-01-01T00:00:00Z");

async function getEntityTypeId(tx: Tx, type: "organisational_units" | "persons"): Promise<string> {
	const row = await tx.query.entityTypes.findFirst({ where: { type }, columns: { id: true } });
	assert(row, `${type} entity type not found in database`);
	return row.id;
}

/** A published organisational unit of the given type, returning its document id. */
async function seedUnit(tx: Tx, type: UnitType): Promise<string> {
	const [typeId, unitType] = await Promise.all([
		getEntityTypeId(tx, "organisational_units"),
		tx.query.organisationalUnitTypes.findFirst({ where: { type }, columns: { id: true } }),
	]);
	assert(unitType, `${type} unit type not found in database`);

	const { documentId, versionId } = await createPublishedDocument(
		tx,
		typeId,
		`rep-test-${randomUUID()}`,
	);
	await tx
		.insert(schema.organisationalUnits)
		.values({ id: versionId, name: `rep-test-${randomUUID()}`, typeId: unitType.id });

	return documentId;
}

async function seedPerson(tx: Tx): Promise<string> {
	const typeId = await getEntityTypeId(tx, "persons");
	const { documentId, versionId } = await createPublishedDocument(
		tx,
		typeId,
		`rep-test-${randomUUID()}`,
	);
	const name = `rep-test-${randomUUID()}`;
	await tx.insert(schema.persons).values({ id: versionId, name, sortName: name });

	return documentId;
}

async function relatePerson(
	tx: Tx,
	person: string,
	unit: string,
	role: RoleType,
	duration?: { start: Date; end?: Date },
): Promise<string> {
	const roleType = await tx.query.personRoleTypes.findFirst({
		where: { type: role },
		columns: { id: true },
	});
	assert(roleType, `${role} role type not found in database`);

	const [row] = await tx
		.insert(schema.personsToOrganisationalUnits)
		.values({
			personDocumentId: person,
			organisationalUnitDocumentId: unit,
			roleTypeId: roleType.id,
			duration: duration ?? { start: past },
		})
		.returning({ id: schema.personsToOrganisationalUnits.id });
	assert(row);
	return row.id;
}

async function makeMember(
	tx: Tx,
	institution: string,
	consortium: string,
	duration?: { start: Date; end?: Date },
): Promise<void> {
	const status = await tx.query.organisationalUnitStatus.findFirst({
		where: { status: "is_member_of" },
		columns: { id: true },
	});
	assert(status, "is_member_of status not found in database");

	await tx.insert(schema.organisationalUnitsRelations).values({
		unitDocumentId: institution,
		relatedUnitDocumentId: consortium,
		status: status.id,
		duration: duration ?? { start: past },
	});
}

/** The check's findings for one consortium, as [person, kind, number of institutions]. */
async function findingsFor(tx: Tx, consortium: string): Promise<Array<[string, string, number]>> {
	const { findings } = await checkInstitutionalRepresentatives(tx);
	return findings
		.filter((finding) => finding.consortium.documentId === consortium)
		.map((finding): [string, string, number] => [
			finding.person.documentId,
			finding.kind,
			finding.institutions.length,
		])
		.toSorted((a, b) => a[1].localeCompare(b[1]));
}

describe("checkInstitutionalRepresentatives", () => {
	it("derives the institution only from an affiliation with a current member", async () => {
		await withTransaction(async (tx) => {
			const consortium = await seedUnit(tx, "national_consortium");
			const member = await seedUnit(tx, "institution");
			const nonMember = await seedUnit(tx, "institution");
			const formerMember = await seedUnit(tx, "institution");
			const person = await seedPerson(tx);

			await makeMember(tx, member, consortium);
			await makeMember(tx, formerMember, consortium, { start: past, end: ended });
			await relatePerson(tx, person, member, "is_affiliated_with");
			await relatePerson(tx, person, nonMember, "is_affiliated_with");
			await relatePerson(tx, person, formerMember, "is_affiliated_with");
			await relatePerson(tx, person, consortium, "institutional_representative");

			// Three affiliations, but only one with a current member: unambiguous, so not reported.
			expect(await findingsFor(tx, consortium)).toStrictEqual([]);
		});
	});

	it("ignores an ended affiliation and an ended representation", async () => {
		await withTransaction(async (tx) => {
			const consortium = await seedUnit(tx, "national_consortium");
			const member = await seedUnit(tx, "institution");
			const current = await seedPerson(tx);
			const former = await seedPerson(tx);

			await makeMember(tx, member, consortium);
			await relatePerson(tx, current, member, "is_affiliated_with", { start: past, end: ended });
			await relatePerson(tx, current, consortium, "institutional_representative_deputy");
			await relatePerson(tx, former, consortium, "institutional_representative", {
				start: past,
				end: ended,
			});

			expect(await findingsFor(tx, consortium)).toStrictEqual([[current, "no_institution", 0]]);
		});
	});

	it("reports representatives with no or several member institutions, not those with one", async () => {
		await withTransaction(async (tx) => {
			const consortium = await seedUnit(tx, "national_consortium");
			const [first, second] = await Promise.all([
				seedUnit(tx, "institution"),
				seedUnit(tx, "institution"),
			]);
			const [ok, unaffiliated, ambiguous] = await Promise.all([
				seedPerson(tx),
				seedPerson(tx),
				seedPerson(tx),
			]);

			await makeMember(tx, first, consortium);
			await makeMember(tx, second, consortium);
			await relatePerson(tx, ok, first, "is_affiliated_with");
			await relatePerson(tx, ambiguous, first, "is_affiliated_with");
			await relatePerson(tx, ambiguous, second, "is_affiliated_with");
			for (const person of [ok, unaffiliated, ambiguous]) {
				await relatePerson(tx, person, consortium, "institutional_representative");
			}

			expect(await findingsFor(tx, consortium)).toStrictEqual([
				[unaffiliated, "no_institution", 0],
				[ambiguous, "several_institutions", 2],
			]);
		});
	});
});
