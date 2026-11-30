"use client";

import { Badge } from "@dariah-eric/ui/badge";
import { Link } from "@dariah-eric/ui/link";
import {
	Table,
	TableBody,
	TableCell,
	TableColumn,
	TableHeader,
	TableRow,
} from "@dariah-eric/ui/table";
import { useExtracted } from "next-intl";
import { Fragment, type ReactNode } from "react";

import { Paginate } from "@/app/(app)/[locale]/(dashboard)/dashboard/_components/paginate";
import { useClientPagination } from "@/app/(app)/[locale]/(dashboard)/dashboard/administrator/maintenance/_lib/use-client-pagination";
import type {
	InstitutionalRepresentativeCheckResult,
	InstitutionalRepresentativeFinding,
	InstitutionalRepresentativeFindingKind,
} from "@/lib/data/data-integrity";
import { getEntityDetailHref, getOrganisationalUnitDetailHref } from "@/lib/entity-detail-href";
import { formatRoleType } from "@/lib/format-role-type";

interface InstitutionalRepresentativesCheckProps {
	result: InstitutionalRepresentativeCheckResult;
}

const kindBadgeIntents: Record<InstitutionalRepresentativeFindingKind, "amber" | "rose"> = {
	no_institution: "rose",
	several_institutions: "amber",
};

function EntityLink(
	props: Readonly<{
		entity: InstitutionalRepresentativeFinding["person"];
		href: (slug: string) => string | null;
	}>,
): ReactNode {
	const { entity, href } = props;
	const target = entity.slug != null ? href(entity.slug) : null;

	return target != null ? (
		<Link className="underline" href={target}>
			{entity.label}
		</Link>
	) : (
		entity.label
	);
}

export function InstitutionalRepresentativesCheck(
	props: Readonly<InstitutionalRepresentativesCheckProps>,
): ReactNode {
	const { result } = props;

	const t = useExtracted();

	const kindLabels: Record<InstitutionalRepresentativeFindingKind, string> = {
		no_institution: t("no member institution"),
		several_institutions: t("several member institutions"),
	};

	const findings = result.findings.map((finding) => {
		return { ...finding, id: finding.relationId };
	});

	const { page, pageItems, perPage, setPage, totalItems, totalPages } =
		useClientPagination(findings);

	return (
		<Fragment>
			<Table
				aria-label={t("Institutional representatives")}
				className="[--gutter:var(--layout-padding)] sm:[--gutter:var(--layout-padding)]"
			>
				<TableHeader>
					<TableColumn id="person" isRowHeader={true}>
						{t("Person")}
					</TableColumn>
					<TableColumn id="consortium">{t("National consortium")}</TableColumn>
					<TableColumn id="problem">{t("Problem")}</TableColumn>
				</TableHeader>
				<TableBody
					items={pageItems}
					renderEmptyState={() => (
						<p className="p-(--gutter) text-sm text-muted-fg">
							{t("No data-integrity issues found.")}
						</p>
					)}
				>
					{(finding) => (
						<TableRow id={finding.id}>
							<TableCell>
								<div className="flex flex-col items-start gap-y-1">
									<EntityLink
										entity={finding.person}
										href={(slug) => getEntityDetailHref({ entityType: "persons", slug })}
									/>
									<Badge intent="secondary">{formatRoleType(finding.roleType)}</Badge>
								</div>
							</TableCell>
							<TableCell>
								<EntityLink
									entity={finding.consortium}
									href={(slug) => getOrganisationalUnitDetailHref("national_consortium", slug)}
								/>
							</TableCell>
							<TableCell>
								<div className="flex flex-col items-start gap-y-1 whitespace-normal">
									<Badge intent={kindBadgeIntents[finding.kind]}>{kindLabels[finding.kind]}</Badge>
									{finding.kind === "no_institution" ? (
										<span className="text-xs text-muted-fg max-inline-96">
											{t(
												"None of the person's current affiliations is with a current member of this consortium. Add the affiliation, or check the institution's membership.",
											)}
										</span>
									) : (
										<span className="text-xs text-muted-fg max-inline-96">
											{t(
												"The person is affiliated with several members, so the institution represented is ambiguous. End the affiliations that no longer apply:",
											)}{" "}
											{finding.institutions.map((institution, index) => (
												<Fragment key={institution.documentId}>
													{index > 0 ? ", " : null}
													<EntityLink
														entity={institution}
														href={(slug) => getOrganisationalUnitDetailHref("institution", slug)}
													/>
												</Fragment>
											))}
										</span>
									)}
								</div>
							</TableCell>
						</TableRow>
					)}
				</TableBody>
			</Table>

			{totalItems > perPage ? (
				<Paginate
					page={page}
					perPage={perPage}
					setPage={setPage}
					total={totalPages}
					totalItems={totalItems}
				/>
			) : null}
		</Fragment>
	);
}
