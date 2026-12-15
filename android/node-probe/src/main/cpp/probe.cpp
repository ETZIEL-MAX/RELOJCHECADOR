#include <jni.h>
#include <cstdlib>
#include <fcntl.h>
#include <node.h>
#include <string>
#include <unistd.h>
#include <vector>

extern "C" JNIEXPORT jint JNICALL
Java_com_etziel_relo_nodeprobe_ServerService_startNode(JNIEnv* env, jobject, jobjectArray input) {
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
    // Android descarta la salida de la app: se guarda en un archivo para poder diagnosticar.
    if (const char* log = std::getenv("RELO_LOG")) {
        const int file = open(log, O_WRONLY | O_CREAT | O_TRUNC, 0600);
        if (file >= 0) { dup2(file, 1); dup2(file, 2); close(file); }
    }
    return node::Start(count, argv.data());
}
