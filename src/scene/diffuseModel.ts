import { Constants } from '@babylonjs/core/Engines/constants';
import { PBRBRDFConfiguration } from '@babylonjs/core/Materials/PBR/pbrBRDFConfiguration';

/**
 * Every light of every pixel goes through the diffuse model. Babylon's default, Oren-Nayar, costs
 * more than Lambert and gives the same picture here: no material sets a diffuse roughness.
 */
export function installDiffuseModel(): void {
  PBRBRDFConfiguration.DEFAULT_DIFFUSE_MODEL = Constants.MATERIAL_DIFFUSE_MODEL_LAMBERT;
}
