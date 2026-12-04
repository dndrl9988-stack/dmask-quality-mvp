const SPLITS = [["train", "학습"], ["validation", "검증"], ["test", "최종 시험"]];
const CLASSES = [["normal", "정상"], ["defect", "불량"]];

export function assessModelReadiness(input = {}) {
  const reasons = [];
  if (!input.labelDefinitionApproved) reasons.push("불량 라벨 기준이 승인되지 않았습니다.");
  if (!input.minimumsApproved) reasons.push("최소 표본 기준이 승인되지 않았습니다.");
  if (!input.testSetLocked) reasons.push("최종 시험 로트가 잠기지 않았습니다.");
  if ((input.syntheticLotCount ?? 0) > 0) reasons.push("교육용 합성 로트는 학습·시험 표본으로 계산하지 않습니다.");
  for (const [split, label] of SPLITS) for (const [klass, classLabel] of CLASSES) {
    const minimum = input.minimums?.[split]?.[klass];
    const count = input.counts?.[split]?.[klass];
    if (!Number.isSafeInteger(minimum) || minimum < 1 || !Number.isSafeInteger(count) || count < 0) {
      reasons.push(`${label} ${classLabel} 표본 기준 또는 실제 건수가 확인되지 않았습니다.`);
    } else if (count < minimum) reasons.push(`${label} ${classLabel} 표본이 승인 최소 기준(${minimum}건)에 미달합니다. 현재 ${count}건입니다.`);
  }
  return { ready: reasons.length === 0, reasons };
}

