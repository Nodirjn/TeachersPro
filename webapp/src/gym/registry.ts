import {
  ArgumentAuction,
  ArgumentBuilder,
  ExampleHunter,
  FivePerspectives,
  MissingLink,
  ReasonRanking,
  ThreeReasons,
  WeakArgument,
  WhyLadder,
} from './activities'

export const ACTIVITY_COMPONENTS = {
  why_ladder: WhyLadder,
  argument_builder: ArgumentBuilder,
  example_hunter: ExampleHunter,
  three_reasons: ThreeReasons,
  reason_ranking: ReasonRanking,
  missing_link: MissingLink,
  five_perspectives: FivePerspectives,
  argument_auction: ArgumentAuction,
  weak_argument: WeakArgument,
} as const
