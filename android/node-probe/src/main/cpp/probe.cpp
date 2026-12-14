#include <jni.h>
#include <node.h>
#include <string>
#include <vector>

extern "C" JNIEXPORT jint JNICALL
Java_com_etziel_relo_nodeprobe_MainActivity_startNode(JNIEnv* env, jobject, jobjectArray input) {
    const jsize count = env->GetArrayLength(input);
    std::vector<std::string> arguments;
    size_t total = 0;
    for (jsize i = 0; i < count; ++i) {
        auto item = static_cast<jstring>(env->GetObjectArrayElement(input, i));
        const char* value = env->GetStringUTFChars(item, nullptr);
        arguments.emplace_back(value);
        total += arguments.back().size() + 1;
        env->ReleaseStringUTFChars(item, value);
        env->DeleteLocalRef(item);
    }
    std::vector<char> data; data.reserve(total);
    std::vector<char*> argv; argv.reserve(count);
    for (const auto& argument : arguments) {
        argv.push_back(data.data() + data.size());
        data.insert(data.end(), argument.begin(), argument.end());
        data.push_back('\0');
    }
    return node::Start(count, argv.data());
}
