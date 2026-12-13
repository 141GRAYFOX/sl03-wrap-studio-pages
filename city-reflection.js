import * as THREE from 'three';

// Render only the damp asphalt's surroundings in linear light. A mirrored
// camera keeps the reflected wheels and doors anchored at the contact patch.
export function roadReflection(asphalt) {
  const mirror = new THREE.PerspectiveCamera();
  const target = new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter
  });
  const uniforms = {
    streetMatrix: {value: new THREE.Matrix4()},
    streetImage: {value: target.texture},
    moisture: {value: 0}
  };
  const mat = asphalt.material, baseCompile = mat.onBeforeCompile;
  const baseKey = mat.customProgramCacheKey();
  mat.customProgramCacheKey = () => baseKey + '-wet-road';
  mat.onBeforeCompile = function (shader, renderer) {
    baseCompile.call(this, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = 'varying vec3 streetWorld;\n' + shader.vertexShader.replace(
      '#include <project_vertex>',
      '#include <project_vertex>\n streetWorld = (modelMatrix * vec4(transformed,1.)).xyz;'
    );
    shader.fragmentShader = `
      uniform mat4 streetMatrix;
      uniform sampler2D streetImage;
      uniform float moisture;
      varying vec3 streetWorld;
      ` + shader.fragmentShader.replace('#include <opaque_fragment>', `
      if (moisture > .001) {
        vec4 projected = streetMatrix * vec4(streetWorld,1.);
        vec2 st = projected.xy / projected.w * .5 + .5;
        vec3 grain = inverseTransformDirection(normal,viewMatrix);
        float grazing = 1. - clamp(normalize(cameraPosition-streetWorld).y,0.,1.);
        float edge = smoothstep(0.,.055,min(min(st.x,st.y),min(1.-st.x,1.-st.y)));
        float level = mix(.04,.52,pow(grazing,3.)) * moisture * edge;
        float filmGrain = 0.5 + 0.5 * sin(3.5*streetWorld.x + sin(5.*streetWorld.z))
                    * cos(3.1*streetWorld.z + sin(6.*streetWorld.x));
        vec2 ripple = (mat3(viewMatrix)*vec3(grain.x,0.,grain.z)).xz;
        vec2 uvWet = st + ripple * vec2(.024,.07) * (.45 + filmGrain);
        float blur = 1.25 + roughnessFactor * 2.5 + filmGrain;
        vec3 shine = texture2D(streetImage,uvWet,blur).rgb;
        shine += texture2D(streetImage,uvWet+vec2(0.,.008),blur+.4).rgb;
        shine += texture2D(streetImage,uvWet-vec2(0.,.008),blur+.4).rgb;
        // Bound the reflected radiance, including below-zero samples from
        // layered headlight lenses in the floating-point reflection buffer.
        vec3 reflection = clamp(shine / 3., 0., 8.);
        outgoingLight = mix(outgoingLight, reflection, level * (.94 - .48 * filmGrain));
      }
      #include <opaque_fragment>`);
  };

  const look = new THREE.Vector3(), size = new THREE.Vector2();
  return {
    dispose(){target.dispose();},
    setWetness(value) { uniforms.moisture.value = value; },
    capture(renderer, scene, camera) {
      if (!uniforms.moisture.value || camera.position.y < .02) return;
      renderer.getDrawingBufferSize(size);
      const scale = Math.min(.84, 1600 / Math.max(size.x,size.y));
      target.setSize(Math.max(1, Math.round(size.x*scale)), Math.max(1, Math.round(size.y*scale)));
      mirror.copy(camera, false);
      mirror.position.y = 2 * asphalt.position.y - camera.position.y;
      camera.getWorldDirection(look);
      look.y *= -1;
      mirror.up.set(0,1,0).applyQuaternion(camera.quaternion);
      mirror.up.y *= -1;
      mirror.lookAt(look.add(mirror.position));
      mirror.updateMatrixWorld();
      uniforms.streetMatrix.value.multiplyMatrices(mirror.projectionMatrix, mirror.matrixWorldInverse);
      const previous = renderer.getRenderTarget();
      asphalt.visible = false;
      try {
        renderer.setRenderTarget(target);
        renderer.render(scene, mirror);
      } finally {
        renderer.setRenderTarget(previous);
        asphalt.visible = true;
      }
    }
  };
}
