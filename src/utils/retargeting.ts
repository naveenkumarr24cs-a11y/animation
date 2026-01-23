import * as THREE from 'three';

export interface HumanoidBoneMapping {
    Hips?: string;
    Spine?: string;
    Chest?: string;
    UpperChest?: string;
    Neck?: string;
    Head?: string;
    LeftShoulder?: string;
    LeftUpperArm?: string;
    LeftLowerArm?: string;
    LeftHand?: string;
    RightShoulder?: string;
    RightUpperArm?: string;
    RightLowerArm?: string;
    RightHand?: string;
    LeftUpperLeg?: string;
    LeftLowerLeg?: string;
    LeftFoot?: string;
    LeftToes?: string;
    RightUpperLeg?: string;
    RightLowerLeg?: string;
    RightFoot?: string;
    RightToes?: string;
}

const HUMAN_BONE_KEYWORDS: Record<keyof HumanoidBoneMapping, string[]> = {
    Hips: ['hips', 'pelvis'],
    Spine: ['spine', 'waist'],
    Chest: ['chest', 'spine1', 'spine01'],
    UpperChest: ['upperchest', 'spine2', 'spine02'],
    Neck: ['neck'],
    Head: ['head'],
    LeftShoulder: ['leftshoulder', 'lshoulder', 'l_shoulder', 'left_shoulder', 'clavicle_l'],
    LeftUpperArm: ['leftupperarm', 'lupperarm', 'l_upperarm', 'left_arm', 'upperarm_l'],
    LeftLowerArm: ['leftlowerarm', 'llowerarm', 'l_lowerarm', 'left_forearm', 'lowerarm_l'],
    LeftHand: ['lefthand', 'lhand', 'l_hand', 'left_wrist', 'hand_l'],
    RightShoulder: ['rightshoulder', 'rshoulder', 'r_shoulder', 'right_shoulder', 'clavicle_r'],
    RightUpperArm: ['rightupperarm', 'rupperarm', 'r_upperarm', 'right_arm', 'upperarm_r'],
    RightLowerArm: ['rightlowerarm', 'rlowerarm', 'r_lowerarm', 'right_forearm', 'lowerarm_r'],
    RightHand: ['righthand', 'rhand', 'r_hand', 'right_wrist', 'hand_r'],
    LeftUpperLeg: ['leftupperleg', 'lupperleg', 'l_upperleg', 'left_thigh', 'thigh_l'],
    LeftLowerLeg: ['leftlowerleg', 'llowerleg', 'l_lowerleg', 'left_calf', 'calf_l'],
    LeftFoot: ['leftfoot', 'lfoot', 'l_foot', 'left_ankle', 'foot_l'],
    LeftToes: ['lefttoes', 'ltoes', 'l_toes', 'left_toe_base', 'toe_l'],
    RightUpperLeg: ['rightupperleg', 'rupperleg', 'r_upperleg', 'right_thigh', 'thigh_r'],
    RightLowerLeg: ['rightlowerleg', 'rlowerleg', 'r_lowerleg', 'right_calf', 'calf_r'],
    RightFoot: ['rightfoot', 'rfoot', 'r_foot', 'right_ankle', 'foot_r'],
    RightToes: ['righttoes', 'rtoes', 'r_toes', 'right_toe_base', 'toe_r'],
};

export function detectHumanoidSkeleton(skeleton: THREE.Skeleton): HumanoidBoneMapping {
    const mapping: HumanoidBoneMapping = {};
    const bones = skeleton.bones;

    for (const bone of bones) {
        const name = bone.name.toLowerCase();

        for (const [key, keywords] of Object.entries(HUMAN_BONE_KEYWORDS)) {
            if (keywords.some(kw => name.includes(kw))) {
                // Simple heuristic: if we already have a match, only replace if the new name is a better match
                // For now, first match wins
                if (!mapping[key as keyof HumanoidBoneMapping]) {
                    mapping[key as keyof HumanoidBoneMapping] = bone.name;
                    break;
                }
            }
        }
    }

    return mapping;
}

export function retargetAnimation(
    sourceClip: THREE.AnimationClip,
    targetMapping: HumanoidBoneMapping,
    sourceMapping: HumanoidBoneMapping
): THREE.AnimationClip {
    // Create a mapping from source bone name to target bone name
    const sourceToTarget: Record<string, string> = {};

    for (const [key, sourceName] of Object.entries(sourceMapping)) {
        const targetName = targetMapping[key as keyof HumanoidBoneMapping];
        if (sourceName && targetName) {
            sourceToTarget[sourceName] = targetName;
        }
    }

    // Clone the clip but remap tracks
    const tracks = sourceClip.tracks.map(track => {
        const parts = track.name.split('.');
        const boneName = parts[0];
        const property = parts[1];

        // Handle name remapping for BVH which often has names like "Scene_Root"
        const mappedBoneName = sourceToTarget[boneName];
        if (mappedBoneName) {
            const newTrack = track.clone();
            newTrack.name = mappedBoneName + '.' + property;

            // If it's the Hips position, we might need to scale it
            if (mappedBoneName.toLowerCase().includes('hips') && property === 'position') {
                // Simple heuristic: adjust position based on skeleton height ratio if needed
                // For now just keep it as is, but we could multiply by target/source ratio
            }

            return newTrack;
        }
        return null;
    }).filter((t): t is THREE.KeyframeTrack => t !== null);

    return new THREE.AnimationClip(sourceClip.name, sourceClip.duration, tracks);
}
