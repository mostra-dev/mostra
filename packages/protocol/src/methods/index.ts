/**
 * Every host protocol method this package defines. `pnpm gen protocol-method` adds entries at the
 * markers; the method itself lives in its own module under `methods/<group>/`.
 */
import type { AnyMethod, AnyNotification } from "../method.ts";
import { ARTIFACT_PROGRESS, ArtifactProgressParams } from "../verify.ts";
import { appOpenMethod } from "./app/open.ts";
import { appPageMethod } from "./app/page.ts";
import { appRequestMethod } from "./app/request.ts";
import { artifactCreateMethod } from "./artifact/create.ts";
import { artifactExportMethod } from "./artifact/export.ts";
import { artifactGetMethod } from "./artifact/get.ts";
import { artifactImportMethod } from "./artifact/import.ts";
import { artifactListMethod } from "./artifact/list.ts";
import { artifactPauseMethod } from "./artifact/pause.ts";
import { artifactPublishMethod } from "./artifact/publish.ts";
import { artifactVerifyMethod } from "./artifact/verify.ts";
import { demoBuildMethod } from "./demo/build.ts";
import { depsAddMethod } from "./deps/add.ts";
import { DEV_NOTIFY, DevNotifyParams, devStartMethod } from "./dev/start.ts";
import { devStopMethod } from "./dev/stop.ts";
import { eventsAckMethod } from "./events/ack.ts";
import { eventsReadMethod } from "./events/read.ts";
import { EVENTS_NOTIFY, EventsNotifyParams, eventsSubscribeMethod } from "./events/subscribe.ts";
import { eventsUnsubscribeMethod } from "./events/unsubscribe.ts";
import { gcRunMethod } from "./gc/run.ts";
import { hostedPushMethod } from "./hosted/push.ts";
import { hostedReleaseMethod } from "./hosted/release.ts";
import { hostedSubmissionMethod } from "./hosted/submission.ts";
import { instanceCheckMethod } from "./instance/check.ts";
import { instanceStatusMethod } from "./instance/status.ts";
import { livePushMethod } from "./live/push.ts";
import { mostraInitializeMethod } from "./mostra/initialize.ts";
import { mostraShutdownMethod } from "./mostra/shutdown.ts";
import { packAddMethod } from "./pack/add.ts";
import { packKitMethod } from "./pack/kit.ts";
import { pluginAddMethod } from "./plugin/add.ts";
import { pluginCommandsMethod } from "./plugin/commands.ts";
import { pluginExportMethod } from "./plugin/export.ts";
import { pluginListMethod } from "./plugin/list.ts";
import { pluginRemoveMethod } from "./plugin/remove.ts";
import { pluginValidateMethod } from "./plugin/validate.ts";
import { portAddressingExternalBaseMethod } from "./port/addressing-external-base.ts";
import { portCaptureScreenshotMethod } from "./port/capture-screenshot.ts";
import { portDraftsMirrorMethod } from "./port/drafts-mirror.ts";
import { portIdentityResolveMethod } from "./port/identity-resolve.ts";
import { portRelayAuthorMethod } from "./port/relay-author.ts";
import { portRelayCallMethod } from "./port/relay-call.ts";
import { portRelayCancelMethod } from "./port/relay-cancel.ts";
import { portRelayLiveMethod } from "./port/relay-live.ts";
import { portRelayReconcileMethod } from "./port/relay-reconcile.ts";
import { portRelayRunMethod } from "./port/relay-run.ts";
import { portReviewsMirrorMethod } from "./port/reviews-mirror.ts";
import { portSecretsGetMethod } from "./port/secrets-get.ts";
import { portSubmissionsDeliverMethod } from "./port/submissions-deliver.ts";
import { portTrustedControlsActivatedMethod } from "./port/trusted-controls-activated.ts";
import { portTrustedControlsPolicyMethod } from "./port/trusted-controls-policy.ts";
import { relayAuthorProgressMethod } from "./relay/author-progress.ts";
import { relayCallBatchMethod } from "./relay/call-batch.ts";
import { relayEffectMethod } from "./relay/effect.ts";
import { relayLiveValueMethod } from "./relay/live-value.ts";
import { relayRunUpdateMethod } from "./relay/run-update.ts";
import { remoteLinkMethod } from "./remote/link.ts";
import { remoteLoginMethod } from "./remote/login.ts";
import { remoteLoginWaitMethod } from "./remote/login-wait.ts";
import { remoteLogoutMethod } from "./remote/logout.ts";
import { remoteStatusMethod } from "./remote/status.ts";
import { remoteTokenMethod } from "./remote/token.ts";
import { resultsGetMethod } from "./results/get.ts";
import { resultsListMethod } from "./results/list.ts";
import { reviewExportMethod } from "./review/export.ts";
import { rosterAddMethod } from "./roster/add.ts";
import { rosterGetMethod } from "./roster/get.ts";
import { rosterRemoveMethod } from "./roster/remove.ts";
import { secretDeleteMethod } from "./secret/delete.ts";
import { secretListMethod } from "./secret/list.ts";
import { secretSetMethod } from "./secret/set.ts";
import { shareListMethod } from "./share/list.ts";
import { shareStartMethod } from "./share/start.ts";
import { shareStopMethod } from "./share/stop.ts";
import { stateGetMethod } from "./state/get.ts";
import { statePatchMethod } from "./state/patch.ts";
import { themeListMethod } from "./theme/list.ts";
import { themeShowMethod } from "./theme/show.ts";
import { viewDefaultMethod } from "./view/default.ts";
import { viewLaunchMethod } from "./view/launch.ts";
import { viewRevokeMethod } from "./view/revoke.ts";
import { viewRotateMethod } from "./view/rotate.ts";
import { viewUrlMethod } from "./view/url.ts";
import { waitMethod } from "./wait/wait.ts";
// gen:method-imports

/** Every host protocol method, in the order they were added. */
export const hostMethods: readonly AnyMethod[] = [
  mostraInitializeMethod,
  mostraShutdownMethod,
  instanceStatusMethod,
  artifactCreateMethod,
  artifactPublishMethod,
  artifactListMethod,
  artifactGetMethod,
  depsAddMethod,
  viewUrlMethod,
  viewRevokeMethod,
  viewRotateMethod,
  stateGetMethod,
  resultsGetMethod,
  waitMethod,
  eventsReadMethod,
  eventsSubscribeMethod,
  eventsUnsubscribeMethod,
  statePatchMethod,
  eventsAckMethod,
  portSubmissionsDeliverMethod,
  portDraftsMirrorMethod,
  portTrustedControlsPolicyMethod,
  portTrustedControlsActivatedMethod,
  secretSetMethod,
  secretListMethod,
  secretDeleteMethod,
  livePushMethod,
  portSecretsGetMethod,
  artifactVerifyMethod,
  viewDefaultMethod,
  viewLaunchMethod,
  gcRunMethod,
  instanceCheckMethod,
  devStartMethod,
  devStopMethod,
  portIdentityResolveMethod,
  shareStartMethod,
  shareStopMethod,
  shareListMethod,
  portAddressingExternalBaseMethod,
  artifactExportMethod,
  artifactImportMethod,
  remoteLoginMethod,
  remoteLoginWaitMethod,
  remoteLogoutMethod,
  remoteStatusMethod,
  remoteTokenMethod,
  hostedPushMethod,
  portRelayRunMethod,
  portRelayCancelMethod,
  portRelayReconcileMethod,
  portRelayCallMethod,
  relayRunUpdateMethod,
  relayCallBatchMethod,
  relayAuthorProgressMethod,
  relayEffectMethod,
  portRelayLiveMethod,
  relayLiveValueMethod,
  hostedSubmissionMethod,
  artifactPauseMethod,
  portRelayAuthorMethod,
  remoteLinkMethod,
  rosterAddMethod,
  rosterRemoveMethod,
  rosterGetMethod,
  resultsListMethod,
  pluginValidateMethod,
  pluginAddMethod,
  pluginListMethod,
  pluginRemoveMethod,
  packAddMethod,
  pluginExportMethod,
  pluginCommandsMethod,
  appOpenMethod,
  appRequestMethod,
  appPageMethod,
  themeListMethod,
  themeShowMethod,
  packKitMethod,
  reviewExportMethod,
  portReviewsMirrorMethod,
  portCaptureScreenshotMethod,
  demoBuildMethod,
  hostedReleaseMethod,
  // gen:methods
];

/** Every notification the instance sends to its clients (INTERFACES §6). */
export const hostNotifications: readonly AnyNotification[] = [
  { method: EVENTS_NOTIFY, params: EventsNotifyParams as AnyNotification["params"] },
  { method: ARTIFACT_PROGRESS, params: ArtifactProgressParams as AnyNotification["params"] },
  { method: DEV_NOTIFY, params: DevNotifyParams as AnyNotification["params"] },
];
