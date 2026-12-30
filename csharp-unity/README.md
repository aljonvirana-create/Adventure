# WILDBOUND 3D — Unity C# Companion Scripts

Because **.NET / Unity** are not installed on this machine and web browsers execute JavaScript/WebGL natively, the live playable game at `http://localhost:8000/index.html` runs in **3D WebGL (Three.js)**.

If you want to build a native desktop or mobile **C# 3D version** later in **Unity**:

1. Create a new **Unity 3D (URP or Built-in)** project.
2. Copy the `.cs` files from this folder into `Assets/Scripts/Wildbound3D/`.
3. Attach `PlayerController3D` to your Ranger/Scout 3D human prefab (with a `CharacterController` component). You can assign `hips`, `torso`, `leftArm`, `rightArm`, `leftLeg`, and `rightLeg` for procedural walk/swing animation, or swap in a Mixamo FBX humanoid rig with Animator!
4. Add an empty GameObject with `WildboundGameManager` and tag your world prefabs:
   - `SharpStone`, `Tree`, `Rock`, `Fish`, `AlphaBoar`
5. Attach `AlphaBoarBoss` to your boar prefab and keep it disabled until Chapter 6 activates it.
